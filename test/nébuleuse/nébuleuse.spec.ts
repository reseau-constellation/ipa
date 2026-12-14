import { writeFileSync } from "fs";
import { join } from "path";
import { expect } from "aegir/chai";
import {
  créerOrbitesTest,
  dossierTempoPropre,
  optionsDéfautLibp2p,
} from "@constl/utils-tests";
import {
  isBrowser,
  isElectronMain,
  isElectronRenderer,
  isNode,
} from "wherearewe";
import { ServiceDonnéesAppli } from "../../src/nébuleuse/services/services.ts";
import {
  ERREUR_DUPLIQUÉS,
  extraireOptionsHélia,
} from "../../src/nébuleuse/nébuleuse.ts";
import {
  FICHIER_VERROU,
  INTERVALE_VERROU,
} from "../../src/nébuleuse/services/dossier.ts";
import { ServiceAppli } from "../../src/nébuleuse/appli/index.ts";
import { utiliserFauxChronomètres } from "../utils.ts";
import { créerNébuleusesTest, NébuleuseTest } from "./utils.ts";
import type sinon from "sinon";
import type { ServicesNécessairesDonnées } from "../../src/nébuleuse/services/services.ts";
import type {
  OptionsAppli,
  ServicesAppli,
} from "../../src/nébuleuse/appli/appli.ts";
import type { ServicesLibp2pNébuleuse } from "../../src/nébuleuse/services/libp2p/libp2p.ts";
import type { OrbitDB } from "@orbitdb/core";
import type { JSONSchemaType } from "ajv";
import type { HeliaWithLibp2p } from "@helia/libp2p";
import type { PartielRécursif } from "@constl/interface";
import type { GénérateurOptionsLibp2p } from "@constl/interface/libp2p";

describe("Nébuleuse", function () {
  describe("options - extraire libp2p et Hélia", function () {
    let orbite: OrbitDB<ServicesLibp2pNébuleuse>;
    let hélia: HeliaWithLibp2p<ServicesLibp2pNébuleuse>;
    let fermer: () => Promise<void>;

    const libp2p: GénérateurOptionsLibp2p<ServicesLibp2pNébuleuse> = async () =>
      optionsDéfautLibp2p();

    before(async () => {
      const test = await créerOrbitesTest({ n: 1 });
      ({ fermer } = test);

      orbite = test.orbites[0];
      hélia = orbite.ipfs;
    });

    after(async () => await fermer());

    it("extraire Hélia - Orbite", () => {
      const { hélia: héliaExtraite } = extraireOptionsHélia({
        orbite: { orbite },
      });
      expect(héliaExtraite).to.equal(hélia);
    });

    it("extraire Hélia - Hélia", () => {
      const { hélia: héliaExtraite } = extraireOptionsHélia({
        hélia: { hélia },
      });
      expect(héliaExtraite).to.equal(hélia);
    });

    it("extraire Hélia - absente", () => {
      const { hélia: héliaExtraite } = extraireOptionsHélia({});
      expect(héliaExtraite).to.be.undefined();
    });

    it("extraire Libp2p - Orbite", () => {
      const { libp2p: libp2pExtrait } = extraireOptionsHélia({
        orbite: { orbite },
      });
      expect(libp2pExtrait).to.be.undefined();
    });

    it("extraire Libp2p - Hélia", () => {
      const { libp2p: libp2pExtrait, hélia: héliaExtraite } =
        extraireOptionsHélia({
          hélia: { hélia },
        });
      expect(libp2pExtrait).to.be.undefined();
      expect(héliaExtraite).to.equal(hélia);
    });

    it("extraire Libp2p - Libp2p", () => {
      const { libp2p: libp2pExtrait, hélia: héliaExtraite } =
        extraireOptionsHélia({
          hélia: { libp2p },
        });
      expect(libp2pExtrait).to.equal(libp2p);
      expect(héliaExtraite).to.be.undefined();
    });

    it("extraire Libp2p - absent", () => {
      const { libp2p: libp2pExtrait } = extraireOptionsHélia({});
      expect(libp2pExtrait).to.be.undefined();
    });

    it("erreur si dédoublement hélia + libp2p", () => {
      expect(() =>
        extraireOptionsHélia({
          hélia: { hélia, libp2p },
        }),
      ).to.throw(ERREUR_DUPLIQUÉS);
    });

    it("erreur si dédoublement orbite + libp2p", () => {
      expect(() =>
        extraireOptionsHélia({
          hélia: { libp2p },
          orbite: { orbite },
        }),
      ).to.throw(ERREUR_DUPLIQUÉS);
    });

    it("erreur si dédoublement hélia + orbite", () => {
      expect(() =>
        extraireOptionsHélia({
          orbite: { orbite },
          hélia: { hélia },
        }),
      ).to.throw(ERREUR_DUPLIQUÉS);
    });
  });

  describe("création", function () {
    let nébuleuse: NébuleuseTest;
    let nébuleuses: NébuleuseTest[];
    let fermer: () => void;

    after(async () => {
      fermer?.();
    });

    it("démarrage", async () => {
      ({ nébuleuses, fermer } = await créerNébuleusesTest<
        Record<string, never>
      >({ n: 1 }));
      nébuleuse = nébuleuses[0];

      await nébuleuse.démarrer();
      expect(Object.values(nébuleuse.services).every((s) => s.estDémarré));
    });

    it("fermeture", async () => {
      await nébuleuse.fermer();
      expect(Object.values(nébuleuse.services).every((s) => !s.estDémarré));
    });
  });

  describe("services additionnels", function () {
    class ServiceGénérique extends ServiceAppli {
      constructor({
        services,
        options,
      }: {
        services: ServicesAppli;
        options: OptionsAppli;
      }) {
        super({
          clef: "test générique",
          services,
          options,
        });
      }
    }

    const schémaTest1: JSONSchemaType<PartielRécursif<{ a: number }>> & {
      nullable: true;
    } = {
      type: "object",
      properties: { a: { type: "number", nullable: true } },
      nullable: true,
    };

    class ServiceTest1 extends ServiceDonnéesAppli<"test1", { a: number }> {
      constructor({
        services,
        options,
      }: {
        services: ServicesNécessairesDonnées<{ test1: { a: number } }>;
        options: OptionsAppli;
      }) {
        super({
          clef: "test1",
          services,
          options,
        });
      }
    }

    const schémaTest2: JSONSchemaType<PartielRécursif<{ b: number }>> & {
      nullable: true;
    } = {
      type: "object",
      properties: { b: { type: "number", nullable: true } },
      nullable: true,
    };

    class ServiceTest2 extends ServiceDonnéesAppli<"test2", { b: number }> {
      constructor({
        services,
        options,
      }: {
        services: ServicesNécessairesDonnées<{ test2: { b: number } }>;
        options: OptionsAppli;
      }) {
        super({
          clef: "test2",
          services,
          options,
        });
      }
    }

    type StructureDonnées = {
      test1: { a: number };
      test2: { b: number };
    };

    const schéma: JSONSchemaType<PartielRécursif<StructureDonnées>> = {
      type: "object",
      properties: {
        test1: schémaTest1,
        test2: schémaTest2,
      },
    };

    let nébuleuse: NébuleuseTest<StructureDonnées>;
    let nébuleuses: NébuleuseTest<StructureDonnées>[];
    let fermer: () => void;

    before(async () => {
      ({ nébuleuses, fermer } = await créerNébuleusesTest<StructureDonnées>({
        n: 1,
        services: {
          générique: ({ options, services }) =>
            new ServiceGénérique({ options, services }),
          test1: ({ options, services }) =>
            new ServiceTest1({ options, services }),
          test2: ({ options, services }) =>
            new ServiceTest2({ options, services }),
        },
        options: {
          services: {
            compte: { schéma },
          },
        },
      }));
      nébuleuse = nébuleuses[0];
    });

    after(async () => {
      fermer?.();
    });

    it("accès aux services additionnels", async () => {
      const serviceTest1 = nébuleuse.services.test1;

      expect(serviceTest1).to.exist();
    });
  });

  describe("concurrence ouverture", function () {
    let horloge: sinon.SinonFakeTimers;

    let nébuleuse: NébuleuseTest;
    let nébuleuse2: NébuleuseTest | undefined;

    let dossier: string;
    let effacer: () => void;

    beforeEach(async () => {
      horloge = utiliserFauxChronomètres();
      ({ dossier, effacer } = await dossierTempoPropre());
    });

    afterEach(async () => {
      horloge.restore();

      if (nébuleuse) await nébuleuse.fermer();
      if (nébuleuse2)
        try {
          await nébuleuse2.fermer();
        } catch (e) {
          if (!(e as Error).toString().includes("Erreur de démarrage")) throw e;
        } finally {
          nébuleuse2 = undefined;
        }

      if (effacer) effacer();
    });

    it("erreur pour la deuxième instance", async () => {
      nébuleuse = new NébuleuseTest<Record<string, never>>({
        services: {},
        options: { services: { dossier: { dossier } } },
      });
      await nébuleuse.démarrer();

      nébuleuse2 = new NébuleuseTest<Record<string, never>>({
        services: {},
        options: { services: { dossier: { dossier } } },
      });

      const démarrer = nébuleuse2.démarrer();
      await horloge.tickAsync(INTERVALE_VERROU * 1.5);
      await expect(démarrer).to.be.rejectedWith(
        `Le compte sur ${dossier} est déjà ouvert`,
      );
    });

    it("message verrou", async () => {
      nébuleuse = new NébuleuseTest<Record<string, never>>({
        services: {},
        options: { services: { dossier: { dossier } } },
      });
      await nébuleuse.démarrer();

      const message = "Un message du processus initial.";
      await nébuleuse.services["dossier"].spécifierMessageVerrou({ message });

      nébuleuse2 = new NébuleuseTest<Record<string, never>>({
        services: {},
        options: { services: { dossier: { dossier } } },
      });

      const démarrer = nébuleuse2.démarrer();
      await horloge.tickAsync(INTERVALE_VERROU * 1.5);
      await expect(démarrer).to.be.rejectedWith(message);
    });

    it("réouverture après fermeture", async () => {
      nébuleuse = new NébuleuseTest<Record<string, never>>({
        services: {},
        options: { services: { dossier: { dossier } } },
      });
      await nébuleuse.démarrer();

      const idCompte = await nébuleuse.compte.obtIdCompte();
      await nébuleuse.fermer();

      nébuleuse = new NébuleuseTest<Record<string, never>>({
        services: {},
        options: { services: { dossier: { dossier } } },
      });
      await nébuleuse.démarrer();

      expect(await nébuleuse.compte.obtIdCompte()).to.equal(idCompte);
    });

    it("fichier verrou résiduel", async () => {
      // On simule un fichier verrou qui n'aurait pas été bien effacé à la fermeture
      if (isElectronMain || isNode) {
        writeFileSync(join(dossier, FICHIER_VERROU), "");
      } else {
        localStorage.setItem(
          join(dossier, FICHIER_VERROU),
          JSON.stringify({ message: "", temps: Date.now() }),
        );
      }

      // On peut démarrer malgré tout
      nébuleuse = new NébuleuseTest<Record<string, never>>({
        services: {},
        options: { services: { dossier: { dossier } } },
      });
      const démarrer = nébuleuse.démarrer();
      await horloge.tickAsync(INTERVALE_VERROU * 1.5);
      await démarrer;

      const idCompte = await nébuleuse.compte.obtIdCompte();
      expect(nébuleuse.compte.idCompteValide(idCompte)).to.be.true();
    });
  });

  describe("fermeture", function () {
    let nébuleuse: NébuleuseTest;
    let dossier: string;
    let effacer: () => void;

    before(async () => {
      ({ dossier, effacer } = await dossierTempoPropre());
      nébuleuse = new NébuleuseTest<Record<string, never>>({
        services: {},
        options: { services: { dossier: { dossier } } },
      });
    });

    after(async () => {
      await nébuleuse?.fermer();
      effacer?.();
    });

    it("fermeture immédiatement après ouverture", async function () {
      // if (!isNode || process.platform === "win32") this.skip(); // Pour l'instant
      await nébuleuse.démarrer();
      await nébuleuse.fermer();
    });
  });

  describe("effacer", function () {
    let idCompte: string;

    let nébuleuse: NébuleuseTest;
    let dossier: string;
    let effacer: () => void;

    before(async () => {
      ({ dossier, effacer } = await dossierTempoPropre());
      nébuleuse = new NébuleuseTest<Record<string, never>>({
        services: {},
        options: { services: { dossier: { dossier } } },
      });
      await nébuleuse.démarrer();
      idCompte = await nébuleuse.services["compte"].obtIdCompte();
    });

    after(async () => {
      await nébuleuse?.fermer();
      effacer?.();
    });

    it("données compte bien effacées", async function () {
      // Pour l'instant, la réinitialiation des `Datastore` et `Blockstore` empêchent le redémarrage du compte
      // sur le navigateur.
      if (isBrowser || isElectronRenderer) this.skip();

      await nébuleuse.effacer();

      // On rouvre une nouvelle nébuleuse avec le même dossier
      nébuleuse = new NébuleuseTest<Record<string, never>>({
        services: {},
        options: { services: { dossier: { dossier } } },
      });
      await nébuleuse.démarrer();
      const nouvelIdCompte = await nébuleuse.services["compte"].obtIdCompte();

      // Rien de l'ancien compte ne devrait rester
      expect(nouvelIdCompte).to.not.equal(idCompte);
    });
  });
});
