import { isValidAddress } from "@orbitdb/core";
import PQueue from "p-queue";
import { TypedEmitter } from "tiny-typed-emitter";
import { anySignal, type ClearableSignal } from "any-signal";
import {
  MEMBRE,
  type Rôle,
  MODÉRATRICE,
  type AccèsUtilisateur,
  type AccèsDispositif,
} from "@constl/interface/accès";
import { estErreurAvortée } from "../../../utils.ts";
import { appelerLorsque } from "../../utils.ts";
import { estContrôleurNébuleuse } from "./contrôleurNébuleuse.ts";
import type { OrbitDB } from "@orbitdb/core";
import type { Oublier } from "@constl/interface";

export const rôlePlusPuissant = (rôles: Set<Rôle>): Rôle | undefined => {
  if (rôles.has(MODÉRATRICE)) return MODÉRATRICE;
  else if (rôles.has(MEMBRE)) return MEMBRE;
  else return undefined;
};

class AccèsCompte {
  orbite: OrbitDB;
  idCompte: string;

  dispositifs: string[];
  événements: TypedEmitter<{
    démarré: (args: { oublier?: Oublier }) => void;
    misÀJour: () => void;
  }>;

  estDémarré?: { oublier?: Oublier };
  oublier?: Oublier;

  signaleurArrêt: AbortController;

  constructor(orbite: OrbitDB, idCompte: string) {
    this.orbite = orbite;
    this.idCompte = idCompte;

    this.dispositifs = [];
    this.événements = new TypedEmitter();

    this.signaleurArrêt = new AbortController();
  }

  async démarrer({ signal }: { signal?: AbortSignal } = {}): Promise<void> {
    const signalFinal = anySignal([this.signaleurArrêt.signal, signal]);
    try {
      const bd = await this.orbite
        .open(this.idCompte, { signal: signalFinal })
        .finally(() => signalFinal.clear());

      const accèsCompte = bd.access;

      if (!estContrôleurNébuleuse(accèsCompte)) {
        await bd.close();
        throw new Error(accèsCompte.type);
      }
      accèsCompte.bd.events.setMaxListeners(1000);

      const suiviCompte = async () => {
        const tous = await accèsCompte.bd.all();
        // On ne différencie pas entre les membres et les modératrices pour les dispositifs d'un compte
        this.dispositifs = [accèsCompte.écriture, ...tous.map((x) => x.key)];
        this.événements.emit("misÀJour");
      };

      const oublierÉvénements = appelerLorsque({
        émetteur: accèsCompte.bd.events,
        événement: "update",
        f: suiviCompte,
      });
      await suiviCompte();

      const oublier = async () => {
        await oublierÉvénements();
        await bd.close();
      };

      this.estDémarré = { oublier };
    } catch {
      this.estDémarré = {};
    } finally {
      signalFinal.clear();
      this.événements.emit("démarré", this.estDémarré as { oublier?: Oublier });
    }
  }

  démarré(): Promise<{ oublier?: Oublier }> {
    return new Promise((compléter) => {
      if (this.estDémarré) compléter(this.estDémarré);
      this.événements.once("démarré", compléter);
    });
  }

  async fermer() {
    this.signaleurArrêt.abort();
    const { oublier } = await this.démarré();
    await oublier?.();
  }
}

export class AccèsParComptes {
  orbite: OrbitDB;
  queue: PQueue;
  événements: TypedEmitter<{ misÀJour: () => void }>;
  oublier: Oublier[];
  signaleurArrêt: AbortController;

  _comptes: Map<string, { rôles: Set<Rôle>; accès: AccèsCompte }>;
  _dispositifs: Map<string, Set<Rôle>>;

  constructor({ orbite }: { orbite: OrbitDB }) {
    this.orbite = orbite;

    this.queue = new PQueue({ concurrency: 1 });
    this.événements = new TypedEmitter();
    this.oublier = [];
    this.signaleurArrêt = new AbortController();

    this._comptes = new Map();
    this._dispositifs = new Map();
  }

  async autoriser({
    id,
    rôle,
    signal,
  }: {
    id: string;
    rôle: Rôle;
    signal?: AbortSignal;
  }) {
    const tâche = async () => {
      if (isValidAddress(id)) {
        let utilisateur = this._comptes.get(id);
        if (!utilisateur) {
          const accèsCompte = new AccèsCompte(this.orbite, id);
          utilisateur = {
            accès: accèsCompte,
            rôles: new Set([rôle]),
          };

          this._comptes.set(id, utilisateur);

          this.événements.emit("misÀJour");

          const oublierUtilisateur = appelerLorsque({
            émetteur: accèsCompte.événements,
            événement: "misÀJour",
            f: () => {
              this.événements.emit("misÀJour");
            },
          });

          const oublier = async () => {
            await oublierUtilisateur();
            await accèsCompte.fermer();
          };
          this.oublier.push(oublier);
          const signalFinal = anySignal([signal, this.signaleurArrêt.signal]);
          try {
            await accèsCompte.démarrer({ signal: signalFinal });
          } catch (e) {
            if (!estErreurAvortée(e as Error)) throw e;
            return;
          } finally {
            signalFinal.clear();
          }
        }
        utilisateur.rôles.add(rôle);
      } else {
        let dispositif = this._dispositifs.get(id);
        if (!dispositif) {
          dispositif = new Set();
          this._dispositifs.set(id, dispositif);
        }
        dispositif.add(rôle);
      }
      this.événements.emit("misÀJour");
    };
    this.queue.add(tâche);
  }

  get utilisateurs(): AccèsUtilisateur[] {
    return [...this._comptes.entries()]
      .map(([idCompte, info]) => ({
        idCompte,
        rôle: rôlePlusPuissant(info.rôles),
      }))
      .filter((x) => x.rôle) as AccèsUtilisateur[];
  }

  get dispositifs(): AccèsDispositif[] {
    const dispositifsCompte = [...this._comptes.values()]
      .map(({ rôles, accès }) => {
        const rôle = rôlePlusPuissant(rôles);
        return accès.dispositifs.map((idDispositif) => ({
          idDispositif,
          rôle,
        }));
      })
      .flat()
      .filter((x) => x.rôle) as AccèsDispositif[];

    const dispositifsDirectes = [...this._dispositifs.entries()]
      .map(([idDispositif, rôles]) => {
        return {
          idDispositif,
          rôle: rôlePlusPuissant(rôles),
        };
      })
      .filter((x) => x.rôle) as AccèsDispositif[];
    return [...dispositifsCompte, ...dispositifsDirectes];
  }

  async estUnMembre(id: string): Promise<boolean> {
    await this.àJour();

    // Les modératrices sont aussi des membres
    if (isValidAddress(id)) {
      return !!(
        this._comptes.get(id)?.rôles.has(MEMBRE) ||
        this._comptes.get(id)?.rôles.has(MODÉRATRICE)
      );
    } else {
      return !!this.dispositifs.find((d) => d.idDispositif === id);
    }
  }

  async estUneModératrice(id: string): Promise<boolean> {
    await this.àJour();

    if (isValidAddress(id)) {
      return !!this._comptes.get(id)?.rôles.has(MODÉRATRICE);
    } else {
      return !!this.dispositifs.find(
        (d) => d.idDispositif === id && d.rôle === MODÉRATRICE,
      );
    }
  }

  async estAutorisé(id: string): Promise<boolean> {
    return (await this.estUneModératrice(id)) || (await this.estUnMembre(id));
  }

  async existeDéjà({ id, rôle }: { id: string; rôle: Rôle }) {
    if (rôle === "MEMBRE")
      return (await this.estUnMembre(id)) || (await this.estUneModératrice(id));
    else return await this.estUneModératrice(id);
  }

  async àJour(): Promise<void> {
    await this.queue.onIdle();
  }

  async fermer(): Promise<void> {
    this.queue.clear();
    this.signaleurArrêt.abort();
    await this.àJour();
    await Promise.allSettled(this.oublier.map((f) => f()));
  }
}
