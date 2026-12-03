import { typedNested } from "@constl/bohr-db";
import { TypedEmitter } from "tiny-typed-emitter";
import {
  faisRien,
  ignorerNonDéfinis,
  suivreFonctionImbriquée,
  uneFois,
} from "@constl/utils-ipa";
import { isValidAddress } from "@orbitdb/core";
import { merge } from "ts-deepmerge";
import {
  MODÉRATRICE,
  type AccèsDispositif,
  MEMBRE,
  type AccèsUtilisateur,
  type Rôle,
} from "@constl/interface/accès";
import { ServiceAppli } from "../../appli/index.ts";
import { ajouterPréfixes, enleverPréfixes } from "../../../utils.ts";
import { cacheSuivi } from "../../cache.ts";
import {
  CLEF_ID_COMPTE,
  CLEF_N_CHANGEMENT_COMPTES,
  MAX_TAILLE_IMAGE_SAUVEGARDER,
  MAX_TAILLE_IMAGE_VISUALISER,
} from "../consts.ts";
import { appelerLorsque } from "../utils.ts";
import { estErreurAvortée } from "../../utils.ts";
import { STATUTS } from "../../appli/consts.ts";
import { ContrôleurNébuleuse, estContrôleurNébuleuse } from "./accès/index.ts";
import type { OptionsAppli } from "../../appli/appli.ts";
import type {
  Oublier,
  Suivi,
  PartielRécursif,
  RequisRécursif,
} from "@constl/interface";
import type {
  BdsOrbite,
  ServiceOrbite,
  ServicesNécessairesOrbite,
} from "../orbite/orbite.ts";
import type { ServicesLibp2pNébuleuse } from "../libp2p/libp2p.ts";
import type { OptionsContrôleurNébuleuse } from "./accès/index.ts";
import type { NestedDatabaseType, NestedValue } from "@orbitdb/nested-db";
import type { TypedNested } from "@constl/bohr-db";
import type { JSONSchemaType } from "ajv";
import type { InfosComplètesPair } from "@constl/interface/réseau";

export type ConstsCompte = {
  maxTailleImageSauvegarder: number;
  maxTailleImageVisualiser: number;
};

export type OptionsServiceCompte<T extends { [clef: string]: NestedValue }> = {
  consts?: ConstsCompte;
  schéma: JSONSchemaType<PartielRécursif<T>>;
};

const défautsConstsCompte: RequisRécursif<ConstsCompte> = {
  maxTailleImageSauvegarder: MAX_TAILLE_IMAGE_SAUVEGARDER,
  maxTailleImageVisualiser: MAX_TAILLE_IMAGE_VISUALISER,
};

export type ServicesNécessairesCompte =
  ServicesNécessairesOrbite<ServicesLibp2pNébuleuse> & {
    orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
  };

export type ÉvénementsCompte = {
  changementCompte: (args: { idCompte: string }) => void;
};

type RetourDémarrageCompte<T extends { [clef: string]: NestedValue }> = {
  idCompte: string;
  bd: TypedNested<T>;
  oublier: Oublier;
};

export class BaseServiceCompte<
  T extends { [clef: string]: NestedValue } = {
    [clef: string]: NestedValue;
  },
> extends ServiceAppli<
  "compte",
  ServicesNécessairesCompte,
  RetourDémarrageCompte<T>,
  Required<OptionsServiceCompte<T>>
> {
  événements: TypedEmitter<
    {
      démarré: (args: RetourDémarrageCompte<T>) => void;
    } & ÉvénementsCompte
  >;

  constructor({
    services,
    options,
  }: {
    services: ServicesNécessairesCompte;
    options: OptionsServiceCompte<T> & OptionsAppli;
  }) {
    const consts = merge({}, options.consts || {}, défautsConstsCompte);

    super({
      clef: "compte",
      services,
      dépendances: ["orbite", "libp2p", "journal", "stockage"],
      options: { ...options, consts },
    });

    this.événements = new TypedEmitter();
  }

  async démarrer() {
    const { idCompte, bd, oublier } = await this.initialiserBdCompte();

    const bdTypée = typedNested({
      db: bd,
      schema: this.options.schéma,
    });
    this.estDémarré = { idCompte, bd: bdTypée, oublier };
    return await super.démarrer();
  }

  async fermer() {
    const { oublier } = await this.démarré();
    this.statut = STATUTS.FERMETURE_EN_COURS;

    await oublier();
    await super.fermer();
  }

  async initialiserBdCompte(): Promise<{
    idCompte: string;
    bd: NestedDatabaseType;
    oublier: Oublier;
  }> {
    let idCompte = await this.service("stockage").obtenirItem({
      clef: CLEF_ID_COMPTE,
    });

    if (idCompte) {
      const { bd, oublier } = await this.service("orbite").ouvrirBd({
        id: enleverPréfixes(idCompte),
        type: "nested",
      });

      return { idCompte, bd, oublier };
    }

    const orbite = this.service("orbite");
    const { bd, oublier } = await orbite.créerBd({ type: "nested" });
    idCompte = ajouterPréfixes(bd.address, "/nébuleuse/compte");

    await this.service("stockage").sauvegarderItem({
      clef: CLEF_ID_COMPTE,
      valeur: idCompte,
    });
    return { idCompte, bd, oublier };
  }

  // Accès configuration
  async maxTailleImages(): Promise<{
    visualiser: number;
    sauvegarder: number;
  }> {
    return {
      sauvegarder: this.options.consts.maxTailleImageSauvegarder,
      visualiser: this.options.consts.maxTailleImageVisualiser,
    };
  }

  // Gestion compte

  async obtIdCompte(): Promise<string> {
    const { idCompte } = await this.démarré();
    return idCompte;
  }

  async obtIdLibp2p(): Promise<string> {
    const libp2p = await this.service("libp2p").libp2p();
    return libp2p.peerId.toString();
  }

  async obtIdDispositif(): Promise<string> {
    // L'identifiant du dispositif est déterminé par l'instance d'OrbitDB
    return await this.service("orbite").obtIdDispositif();
  }

  async obtInfosCompte(): Promise<InfosComplètesPair> {
    const orbite = this.service("orbite");

    const idPair = await this.obtIdLibp2p();
    const idDispositif = await this.obtIdDispositif();
    const idCompte = await this.obtIdCompte();

    const signature = await orbite.signer({
      message: JSON.stringify({ idPair, idDispositif, idCompte }),
    });
    return {
      idPair,
      infos: {
        idDispositif,
        idCompte,
        signature,
      },
    };
  }

  async suivreInfosCompte({
    f,
  }: {
    f: Suivi<InfosComplètesPair>;
  }): Promise<Oublier> {
    const orbite = this.service("orbite");

    const idPair = await this.obtIdLibp2p();
    const idDispositif = await this.obtIdDispositif();

    return await this.suivreIdCompte({
      f: async (idCompte) => {
        const signature = await orbite.signer({
          message: JSON.stringify({ idPair, idDispositif, idCompte }),
        });
        const infos: InfosComplètesPair = {
          idPair,
          infos: { idDispositif, idCompte, signature },
        };

        await f(infos);
      },
    });
  }

  @cacheSuivi
  async suivreIdCompte({ f }: { f: Suivi<string> }): Promise<Oublier> {
    const oublier = appelerLorsque({
      émetteur: this.événements,
      événement: "changementCompte",
      f: async ({ idCompte }) => await f(idCompte),
    });

    await f(await this.obtIdCompte());
    return oublier;
  }

  idCompteValide(id: string): boolean {
    return (
      id.startsWith("/nébuleuse/compte") &&
      isValidAddress(id.replace("/nébuleuse/compte", ""))
    );
  }

  // Dispositifs

  @cacheSuivi
  async suivreDispositifsAutorisés({
    f,
    idCompte,
  }: {
    f: Suivi<string[]>;
    idCompte?: string;
  }): Promise<Oublier> {
    const orbite = this.service("orbite");

    return await suivreFonctionImbriquée({
      fRacine: async ({ fSuivreRacine }) => {
        if (idCompte) {
          await fSuivreRacine(idCompte);
          return faisRien;
        } else {
          return await this.suivreIdCompte({ f: fSuivreRacine });
        }
      },
      fSuivre: async ({
        id,
        fSuivre,
      }: {
        id: string;
        fSuivre: Suivi<string[]>;
      }) => {
        // À faire : option annulation
        const { bd, oublier } = await orbite.ouvrirBd({
          id: enleverPréfixes(id),
        });

        if (estContrôleurNébuleuse(bd.access)) {
          const oublierSuivi = await bd.access.suivreDispositifsAutorisées(
            (x) => fSuivre(x.map((d) => d.idDispositif)),
          );
          return async () => {
            await Promise.allSettled([oublierSuivi(), oublier()]);
          };
        } else
          throw new Error(
            `Gestionnaire d'accès OrbitDB ${bd.access.type} non reconnnu.`,
          );
      },
      f: ignorerNonDéfinis(f),
    });
  }

  async obtDispositifsAutorisés({
    idCompte,
    signal,
  }: {
    idCompte?: string;
    signal?: AbortSignal;
  }): Promise<string[]> {
    const orbite = this.service("orbite");
    idCompte = idCompte ?? (await this.obtIdCompte());

    const { bd, oublier } = await orbite.ouvrirBd({
      id: enleverPréfixes(idCompte),
      signal,
    });

    if (estContrôleurNébuleuse(bd.access)) {
      const dispositifs = (await bd.access.dispositifsAutorisés()).map(
        ({ idDispositif }) => idDispositif,
      );
      await oublier();
      return dispositifs;
    } else
      throw new Error(
        `Gestionnaire d'accès OrbitDB ${bd.access.type} non reconnnu.`,
      );
  }

  async ajouterDispositif({
    idDispositif,
  }: {
    idDispositif: string;
  }): Promise<void> {
    const bd = await this.bd();

    if (estContrôleurNébuleuse(bd.access))
      await bd.access.autoriser(MODÉRATRICE, idDispositif);
    else
      throw new Error(
        `Gestionnaire d'accès OrbitDB ${bd.access.type} non reconnnu.`,
      );
  }

  async rejoindreCompte({
    idCompte,
    signal,
  }: {
    idCompte: string;
    signal?: AbortSignal;
  }): Promise<void> {
    if (!this.idCompteValide(idCompte)) {
      throw new Error(`Adresse compte "${idCompte}" non valide`);
    }

    const { oublier: oublierAncienneBdCompte } = await this.démarré();

    // Attendre de recevoir la permission d'écrire au nouveau compte
    const { bd: bdNouveauCompte, oublier } = await this.service(
      "orbite",
    ).ouvrirBd({ id: enleverPréfixes(idCompte), type: "nested", signal });

    const accès = bdNouveauCompte.access;
    if (!estContrôleurNébuleuse(accès)) {
      await oublier();
      throw new Error(
        `Gestionnaire d'accès OrbitDB ${bdNouveauCompte.access.type} non reconnu.`,
      );
    }

    const moi = await this.obtIdDispositif();

    await uneFois<AccèsDispositif[]>(
      async (f) => accès.suivreDispositifsAutorisées(f),
      {
        condition: (autorisés) =>
          !!autorisés?.find((a) => a.idDispositif === moi),
      },
    );

    // On sauvegarde le nouvel identifiant de compte
    const stockage = this.service("stockage");
    await stockage.sauvegarderItem({ clef: CLEF_ID_COMPTE, valeur: idCompte });

    // Là on peut y aller
    await oublierAncienneBdCompte();
    await this.démarrer();
    await oublier();

    // On garde compte du nombre de changements de compte
    // afin de pouvoir, dans `réseau.ts`, ignorer les anciens changements qui peuvent
    // toujours se propager à travers le réseau
    const texteNChangementsCompte = await stockage.obtenirItem({
      clef: CLEF_N_CHANGEMENT_COMPTES,
    });
    const nChangementsCompte = Number(texteNChangementsCompte) || 0;
    await stockage.sauvegarderItem({
      clef: CLEF_N_CHANGEMENT_COMPTES,
      valeur: (nChangementsCompte + 1).toString(),
    });
    this.événements.emit("changementCompte", { idCompte });
  }

  // Données compte

  async bd(): Promise<TypedNested<T>> {
    const { bd } = await this.démarré();

    return bd;
  }

  async suivreBd({
    f,
    idCompte,
  }: {
    f: Suivi<TypedNested<T> | undefined>;
    idCompte?: string;
  }): Promise<Oublier> {
    const journal = this.service("journal");
    const orbite = this.service("orbite");

    if (idCompte) {
      return await orbite.suivreBdEmboîtéeTypée<T>({
        id: enleverPréfixes(idCompte),
        schéma: this.options.schéma,
        f,
      });
    } else {
      return await suivreFonctionImbriquée<TypedNested<T>>({
        fRacine: async ({ fSuivreRacine }) =>
          await this.suivreIdCompte({ f: fSuivreRacine }),
        f,
        fSuivre: async ({ id, fSuivre }) =>
          await orbite.suivreBdEmboîtéeTypée({
            id: enleverPréfixes(id),
            schéma: this.options.schéma,
            f: fSuivre,
          }),
        journal: async (m) => {
          if (!estErreurAvortée(m))
            await journal.écrire({
              message: "Erreur suivi données Orbite : " + m.toString(),
            });
        },
      });
    }
  }

  async permission({
    idObjet,
  }: {
    idObjet: string;
  }): Promise<Rôle | undefined> {
    const { bd, oublier } = await this.service("orbite").ouvrirBd({
      id: idObjet,
    });

    if (estContrôleurNébuleuse(bd.access)) {
      const monCompte = await this.obtIdCompte();
      const accès = bd.access;
      const rôle = (await accès.utilisateursAutorisés()).find(
        (x) => x.idCompte === enleverPréfixes(monCompte),
      )?.rôle;
      await oublier();
      return rôle;
    } else {
      await oublier();
      throw new Error(`Type d'accès ${bd.access.type} non reconnu.`);
    }
  }

  async suivrePermission({
    idObjet,
    f,
    idCompte,
  }: {
    idObjet: string;
    f: Suivi<Rôle | undefined>;
    idCompte?: string;
  }): Promise<Oublier> {
    let monCompte: string | undefined = undefined;
    let utilisateurs: AccèsUtilisateur[] | undefined = undefined;

    const fFinale = async () => {
      await f(
        utilisateurs?.find((x) => x.idCompte === (idCompte || monCompte))?.rôle,
      );
    };

    const oublierAutorisations = await this.suivreAutorisations({
      idObjet,
      f: async (accès: AccèsUtilisateur[]) => {
        utilisateurs = accès;
        await fFinale();
      },
    });

    const oublierIdCompte = await this.suivreIdCompte({
      f: async (id) => {
        monCompte = id;
        await fFinale();
      },
    });

    return async () => {
      await Promise.allSettled([oublierAutorisations(), oublierIdCompte()]);
    };
  }

  async suivreAutorisations({
    idObjet,
    f,
  }: {
    idObjet: string;
    f: Suivi<AccèsUtilisateur[]>;
  }): Promise<Oublier> {
    const orbite = this.service("orbite");
    const journal = this.service("journal");

    const signaleurOublier = new AbortController();
    const àOublier: Oublier[] = [];

    const pOuverture = orbite
      .ouvrirBd({
        id: enleverPréfixes(idObjet),
        signal: signaleurOublier.signal,
      })
      .then(async ({ bd, oublier: oublierBd }) => {
        àOublier.push(oublierBd);

        const accès = bd.access;
        if (signaleurOublier.signal.aborted) return;

        if (!estContrôleurNébuleuse(accès)) {
          journal.écrire({
            message: `Type d'accès ${bd.access.type} non reconnu.`,
          });
          await f([]);
        } else {
          const oublierAccès = await accès.suivreUtilisateursAutorisés(
            (autorisés) =>
              f(
                autorisés.map((x) => ({
                  rôle: x.rôle,
                  idCompte: ajouterPréfixes(x.idCompte, "/nébuleuse/compte"),
                })),
              ),
          );
          àOublier.push(oublierAccès);
        }
      })
      .catch((e) => {
        if (!estErreurAvortée(e))
          journal.écrire({
            // eslint-disable-next-line no-irregular-whitespace
            message: `Erreur ouverture données Orbite dans suivi autorisations pour ${idObjet} : ${e.toString() + e.stack || ""}`,
          });
      });

    return async () => {
      signaleurOublier.abort();
      // Attendre que la promesse soit complétée ou bien annulée
      await pOuverture;
      await Promise.allSettled([àOublier.map((f) => f())]);
    };
  }

  async créerObjet<T extends keyof BdsOrbite>({
    type,
    optionsAccès,
    nom,
  }: {
    type: T;
    optionsAccès?: OptionsContrôleurNébuleuse;
    nom?: string;
  }) {
    const serviceOrbite = this.service("orbite");
    optionsAccès = optionsAccès || {
      écriture: enleverPréfixes(await this.obtIdCompte()),
    };

    return await serviceOrbite.créerBd({
      type,
      nom,
      options: {
        AccessController: ContrôleurNébuleuse(optionsAccès),
      },
    });
  }

  async donnerAccèsObjet({
    idObjet,
    identité,
    rôle = MEMBRE,
  }: {
    idObjet: string;
    identité: string;
    rôle: Rôle;
  }): Promise<void> {
    identité = enleverPréfixes(identité);

    if (!isValidAddress(identité)) {
      throw new Error(`Identité "${identité}" non valide.`);
    }

    const orbite = this.service("orbite");
    const { bd, oublier } = await orbite.ouvrirBd({ id: idObjet });
    const accès = bd.access;

    if (!estContrôleurNébuleuse(accès)) {
      await oublier();
      throw new Error(`Contrôleur d'accès non reconnu : ${accès.type}`);
    }
    await accès.autoriser(rôle, identité);

    await oublier();
  }
}

/*
Ci-dessous, on exclut les options de l'objet pour éviter des erreurs de type dans les
dans les constructers d'autres services qui dépendent de `ServiceCompte`
*/
export type ServiceCompte<
  T extends { [clef: string]: NestedValue } = {
    [clef: string]: NestedValue;
  },
> = Omit<BaseServiceCompte<T>, "options"> & {
  options: OptionsAppli & Omit<OptionsServiceCompte<T>, "schéma">;
};

export const serviceCompte =
  <T extends { [clef: string]: NestedValue }>(
    optionsCompte: OptionsServiceCompte<T>,
  ) =>
  ({
    options,
    services,
  }: {
    options: OptionsAppli;
    services: ServicesNécessairesCompte;
  }): ServiceCompte<T> => {
    return new BaseServiceCompte<T>({
      services,
      options: { ...optionsCompte, ...options },
    }) as ServiceCompte<T>;
  };
