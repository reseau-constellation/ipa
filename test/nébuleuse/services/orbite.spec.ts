import {
  optionsDéfautLibp2p,
  créerOrbitesTest,
  que,
  dossierTempoPropre,
  obtenir,
} from "@constl/utils-tests";
import {
  IPFSAccessController,
  createOrbitDB,
  isValidAddress,
} from "@orbitdb/core";
import { expect } from "aegir/chai";
import { v4 as uuidv4 } from "uuid";
import { Appli } from "../../../src/nébuleuse/appli/appli.ts";
import {
  BD_ORIGINALE,
  mandatOrbite,
} from "../../../src/nébuleuse/services/orbite/mandat.ts";
import { serviceJournal } from "../../../src/nébuleuse/services/journal.ts";
import { serviceDossier } from "../../../src/nébuleuse/services/dossier.ts";
import {
  serviceOrbite,
  type ServicesNécessairesOrbite,
} from "../../../src/nébuleuse/services/orbite/orbite.ts";
import { serviceHélia } from "../../../src/nébuleuse/services/hélia.ts";
import {
  serviceLibp2p,
  type ServicesLibp2pNébuleuse,
} from "../../../src/nébuleuse/services/libp2p/libp2p.ts";
import { serviceStockage } from "../../../src/nébuleuse/services/stockage.ts";
import { créerHéliaÉphémère } from "../../utils.ts";

import { attendreQue } from "../../appli/utils/fonctions.ts";
import { serviceHéliaTest } from "./utils.ts";
import type { Oublier, PartielRécursif } from "@constl/interface";

import type { JSONSchemaType } from "ajv";
import type { BaseDatabase, KeyValueDatabase, OrbitDB } from "@orbitdb/core";
import type { ServiceOrbite } from "../../../src/nébuleuse/index.ts";

describe("Mandataire OrbitDB", function () {
  let orbites: OrbitDB<ServicesLibp2pNébuleuse>[];
  let fermer: Oublier;

  const mêmeBd = (bd1: BaseDatabase, bd2: BaseDatabase): boolean => {
    // @ts-expect-error Les mandataires des bds orbite ont la propriété `BD_ORIGINALE`
    return bd1[BD_ORIGINALE] === bd2[BD_ORIGINALE];
  };

  before(async () => {
    ({ orbites, fermer } = await créerOrbitesTest({ n: 2 }));
  });

  after(async () => {
    if (fermer) await fermer();
  });

  it("condition concurrence sans mandataire", async () => {
    // Si un jour ce test ne passe plus, c'est que OrbitDB réglé le problème et que le mandataire n'est plus nécessaire !
    const idBd = (
      await orbites[0].open("bd test" + uuidv4(), { type: "keyvalue" })
    ).address;

    await expect(
      Promise.all([orbites[1].open(idBd), orbites[1].open(idBd)]),
    ).to.eventually.be.rejected();
  });

  it("sans concurrence avec le mandataire", async () => {
    const idBd = (
      await orbites[0].open("bd test" + uuidv4(), { type: "keyvalue" })
    ).address;
    const mandat = mandatOrbite(orbites[1]);
    const bd1 = await mandat.open(idBd);
    const bd2 = await mandat.open(idBd);

    expect(mêmeBd(bd1, bd2)).to.be.true();
  });

  it("pas de problème de concurrence avec le mandataire", async () => {
    const idBd = (
      await orbites[0].open("bd test" + uuidv4(), { type: "keyvalue" })
    ).address;
    const mandat = mandatOrbite(orbites[1]);
    const [bd1, bd2] = await Promise.all([
      mandat.open(idBd),
      mandat.open(idBd),
    ]);

    expect(mêmeBd(bd1, bd2)).to.be.true();
  });

  it("multiples instances du mandataire", async () => {
    const idBd = (
      await orbites[0].open("bd test" + uuidv4(), { type: "keyvalue" })
    ).address;

    // Ici on appelle le mandataire séparément sur la même instance d'OrbitDB
    const [bd1, bd2] = await Promise.all([
      mandatOrbite(orbites[1]).open(idBd),
      mandatOrbite(orbites[1]).open(idBd),
    ]);

    expect(mêmeBd(bd1, bd2)).to.be.true();
  });

  it("sans concurrence - ouverture selon le nom", async () => {
    const nomBd = "bd test" + uuidv4();

    const mandat = mandatOrbite(orbites[0]);
    const bd1 = await mandat.open(nomBd, { type: "keyvalue" });
    const bd2 = await mandat.open(nomBd, { type: "keyvalue" });

    expect(mêmeBd(bd1, bd2)).to.be.true();
  });

  it("avec concurrence - ouverture selon le nom", async () => {
    const nomBd = "bd test" + uuidv4();

    const mandat = mandatOrbite(orbites[0]);
    const [bd1, bd2] = await Promise.all([
      mandat.open(nomBd, { type: "keyvalue" }),
      mandat.open(nomBd, { type: "keyvalue" }),
    ]);

    expect(mêmeBd(bd1, bd2)).to.be.true();
  });

  it("sans concurrence - ouverture selon nom et id", async () => {
    const nomBd = "bd test" + uuidv4();

    const mandat = mandatOrbite(orbites[0]);
    const bd1 = await mandat.open(nomBd, { type: "keyvalue" });
    const bd2 = await mandat.open(bd1.address, { type: "keyvalue" });

    expect(mêmeBd(bd1, bd2)).to.be.true();
  });

  it("sans concurrence - ouverture selon le nom mais différent types", async () => {
    const nomBd = "bd test" + uuidv4();

    const mandat = mandatOrbite(orbites[0]);
    const bd1 = await mandat.open(nomBd, { type: "keyvalue" });
    const bd2 = await mandat.open(nomBd, { type: "events" });

    expect(mêmeBd(bd1, bd2)).to.be.false();
  });

  it("avec concurrence - ouverture selon le nom mais différent types", async () => {
    const nomBd = "bd test" + uuidv4();

    const mandat = mandatOrbite(orbites[0]);
    const [bd1, bd2] = await Promise.all([
      mandat.open(nomBd, { type: "keyvalue" }),
      mandat.open(nomBd, { type: "events" }),
    ]);

    expect(mêmeBd(bd1, bd2)).to.be.false();
  });

  it("fermeture bd", async () => {
    const idBd = (
      await orbites[0].open("bd test" + uuidv4(), {
        type: "keyvalue",
        AccessController: IPFSAccessController({
          write: [orbites[0].identity.id, orbites[1].identity.id],
        }),
      })
    ).address;

    const mandat = mandatOrbite(orbites[1]);
    const [bd1, bd2] = (await Promise.all([
      mandat.open(idBd),
      mandat.open(idBd),
    ])) as [KeyValueDatabase, KeyValueDatabase];
    await bd1.close();

    // Toujours ouverte
    await bd1.put("a", 1);
    await bd2.put("b", 2);

    await bd2.close();

    // Bien fermée
    await expect(bd1.put("c", 3)).to.eventually.be.rejected();
    await expect(bd2.put("c", 3)).to.eventually.be.rejected();
  });

  it("réouvrir bd", async () => {
    const idBd = (
      await orbites[0].open("bd test" + uuidv4(), {
        type: "keyvalue",
        AccessController: IPFSAccessController({
          write: [orbites[0].identity.id, orbites[1].identity.id],
        }),
      })
    ).address;

    const mandat = mandatOrbite(orbites[1]);
    const bd = (await mandat.open(idBd)) as KeyValueDatabase;
    await bd.put("a", 1);

    // Fermer
    await bd.close();

    // Bien fermée
    await expect(bd.put("a", 0)).to.eventually.be.rejected();

    // Réouvrir
    const bdRéouverte = (await mandat.open(idBd)) as KeyValueDatabase;

    // Bien ouverte
    await bdRéouverte.put("b", 2);
    const val = await bdRéouverte.all();

    expect(
      val.map((é) => ({ key: é.key, value: é.value })),
    ).to.have.deep.members([
      { key: "a", value: 1 },
      { key: "b", value: 2 },
    ]);
  });

  it("effacer bd", async () => {
    const bd = (await orbites[0].open("bd test" + uuidv4(), {
      type: "keyvalue",
      AccessController: IPFSAccessController({
        write: [orbites[0].identity.id, orbites[1].identity.id],
      }),
    })) as KeyValueDatabase;

    const idBd = bd.address;
    await bd.put("a", 1);

    const mandat = mandatOrbite(orbites[1]);
    const [bd1, bd2] = (await Promise.all([
      mandat.open(idBd),
      mandat.open(idBd),
    ])) as [KeyValueDatabase, KeyValueDatabase];

    await attendreQue(
      async () => (await bd1.all()).length > 0 && (await bd2.all()).length > 0,
    );
    await bd.close();

    await bd1.drop();

    // Bien fermée
    expect((await bd1.all()).length).to.equal(0);
    expect((await bd2.all()).length).to.equal(0);
  });
});

describe("Service Orbite", function () {
  describe("démarrer", function () {
    let dossier: string;
    let effacer: () => void;
    let appli: Appli<
      ServicesNécessairesOrbite & {
        orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
      }
    >;

    before(async () => {
      ({ dossier, effacer } = await dossierTempoPropre());
    });

    after(async () => {
      await appli?.fermer();
      effacer?.();
    });

    it("orbite démarre", async () => {
      appli = new Appli<
        ServicesNécessairesOrbite & {
          orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
        }
      >({
        services: {
          dossier: serviceDossier({ dossier }),
          journal: serviceJournal(),
          libp2p: serviceLibp2p(),
          hélia: serviceHéliaTest(),
          stockage: serviceStockage(),
          orbite: serviceOrbite(),
        },
      });
      await appli.démarrer();

      const orbite = await appli.services["orbite"].orbite();

      expect(orbite).to.exist();
    });
  });

  describe("fermer", function () {
    let appli: Appli<
      ServicesNécessairesOrbite & {
        orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
      }
    >;

    let dossier: string;
    let effacer: () => void;

    beforeEach(async () => {
      ({ dossier, effacer } = await dossierTempoPropre());
    });

    afterEach(async () => {
      await appli?.fermer();
      effacer?.();
    });

    it("orbite fermé si endogène", async () => {
      appli = new Appli<
        ServicesNécessairesOrbite & {
          orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
        }
      >({
        services: {
          dossier: serviceDossier({ dossier }),
          journal: serviceJournal(),
          libp2p: serviceLibp2p(),
          hélia: serviceHéliaTest(),
          stockage: serviceStockage(),
          orbite: serviceOrbite(),
        },
      });
      await appli.démarrer();

      const orbite = await appli.services["orbite"].orbite();
      await appli.fermer();

      expect(orbite.ipfs.libp2p.status).to.equal("stopped");
    });

    it("orbite non fermé si exogène", async () => {
      const libp2p = optionsDéfautLibp2p();
      const hélia = await créerHéliaÉphémère({ libp2p }).start();
      const orbiteOriginale: OrbitDB<ServicesLibp2pNébuleuse> =
        await createOrbitDB({
          ipfs: hélia,
          directory: dossier,
        });

      appli = new Appli<
        ServicesNécessairesOrbite & {
          orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
        }
      >({
        services: {
          dossier: serviceDossier({ dossier }),
          journal: serviceJournal(),
          libp2p: serviceLibp2p(),
          // On n'a pas besoin de ServiceHéliaTest parce que `hélia` est externe
          hélia: serviceHélia({ hélia: orbiteOriginale.ipfs }),
          stockage: serviceStockage(),
          orbite: serviceOrbite({ orbite: orbiteOriginale }),
        },
      });
      await appli.démarrer();

      const orbite = await appli.services["orbite"].orbite();
      await appli.fermer();

      expect(orbite.ipfs.libp2p.status).to.equal("started");
      await orbite.stop();
      await orbite.ipfs.stop();
    });
  });

  describe("bds", function () {
    let dossier: string;
    let effacer: () => void;

    let appli: Appli<
      ServicesNécessairesOrbite & {
        orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
      }
    >;
    const erreurs: string[] = [];

    before(async () => {
      ({ dossier, effacer } = await dossierTempoPropre());
      appli = new Appli<
        ServicesNécessairesOrbite & {
          orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
        }
      >({
        services: {
          dossier: serviceDossier({ dossier }),
          journal: serviceJournal({
            f: (m) => {
              erreurs.push(m);
            },
          }),
          libp2p: serviceLibp2p(),
          hélia: serviceHéliaTest(),
          stockage: serviceStockage(),
          orbite: serviceOrbite(),
        },
      });
      await appli.démarrer();
    });

    after(async () => {
      await appli?.fermer();
      effacer?.();
    });

    it("créer bd", async () => {
      const orbite = appli.services["orbite"];
      const { bd, oublier } = await orbite.créerBd({ type: "keyvalue" });
      await oublier();

      expect(isValidAddress(bd.address)).to.be.true();
    });

    it("ouvrir bd", async () => {
      const orbite = appli.services["orbite"];

      const { bd, oublier } = await orbite.créerBd({ type: "keyvalue" });

      await bd.put("a", 2);
      const val = await bd.get("a");

      await oublier();

      expect(val).to.equal(2);
    });

    it("erreur ouverture si mauvais type", async () => {
      const orbite = appli.services["orbite"];

      const { bd, oublier } = await orbite.créerBd({ type: "keyvalue" });
      const idBd = bd.address;
      await oublier();

      await expect(
        orbite.ouvrirBd({ id: idBd, type: "feed" }),
      ).to.eventually.be.rejectedWith(
        `La bd ${idBd} est de type keyvalue et non feed.`,
      );
    });

    it("suivre bd", async () => {
      const orbite = appli.services["orbite"];

      const { bd, oublier } = await orbite.créerBd({ type: "keyvalue" });
      const idBd = bd.address;

      await bd.put("a", 2);

      const val = await obtenir<KeyValueDatabase>(({ siDéfini }) =>
        orbite.suivreBd({ id: idBd, type: "keyvalue", f: siDéfini() }),
      );
      await oublier();

      expect(await val.get("a")).to.equal(2);
    });

    it("erreur suivi bd si mauvais type", async () => {
      const orbite = appli.services["orbite"];

      const { bd, oublier } = await orbite.créerBd({ type: "keyvalue" });
      const idBd = bd.address;
      await oublier();

      const oublierSuivi = await orbite.suivreBd({
        id: idBd,
        type: "feed",
        f: console.log,
      });
      await attendreQue(() => erreurs.length > 0);
      await oublierSuivi();

      expect(erreurs[0]).to.include(
        `La bd ${idBd} est de type keyvalue et non feed.`,
      );
    });

    it("suivre bd typée", async () => {
      const orbite = appli.services["orbite"];

      const { bd, oublier } = await orbite.créerBd({ type: "nested" });
      const idBd = bd.address;

      const schéma: JSONSchemaType<{ a?: number }> = {
        type: "object",
        properties: { a: { type: "number", nullable: true } },
      };

      let a: number | null | undefined = undefined;
      const oublierTypée = await orbite.suivreBdEmboîtéeTypée<{ a?: number }>({
        id: idBd,
        schéma,
        f: async (bd) => {
          a = await bd.get("a");
        },
      });

      await bd.put("a", 2);
      await que(() => a !== undefined);

      await oublier();
      await oublierTypée();

      expect(a).to.equal(2);
    });

    it("suivre données bd", async () => {
      const orbite = appli.services["orbite"];

      const { bd, oublier } = await orbite.créerBd({ type: "nested" });
      const idBd = bd.address;

      await bd.put("a", 2);
      await oublier();

      const schéma: JSONSchemaType<PartielRécursif<{ a: number }>> = {
        type: "object",
        properties: { a: { type: "number", nullable: true } },
      };

      const val = await obtenir<{ a?: number | null }>(({ siDéfini }) =>
        orbite.suivreDonnéesBdEmboîtée({
          id: idBd,
          schéma,
          f: siDéfini(),
        }),
      );

      expect(val).to.deep.equal({ a: 2 });
    });

    it("effacer bd", async () => {
      const orbite = appli.services["orbite"];

      const { bd, oublier } = await orbite.créerBd({ type: "keyvalue" });
      const idBd = bd.address;

      await bd.put("a", 2);

      await oublier();

      await orbite.effacerBd({ id: idBd });

      const { bd: bdRouverte, oublier: roublier } = await orbite.ouvrirBd({
        id: idBd,
        type: "keyvalue",
      });
      const valeurs = await bdRouverte.all();
      expect(valeurs.length).to.equal(0);

      await roublier();
    });

    it("suivre empreinte tête bd", async () => {
      const orbite = appli.services["orbite"];

      const { bd, oublier } = await orbite.créerBd({ type: "keyvalue" });
      const idBd = bd.address;

      const tête = await obtenir<string>(({ siDéfini }) =>
        orbite.suivreEmpreinteTêteBd({ idBd, f: siDéfini() }),
      );
      expect(tête.length).to.be.greaterThan(0);

      await bd.put("a", 1);

      const pTêteMaintenant = obtenir<string>(({ si }) =>
        orbite.suivreEmpreinteTêteBd({ idBd, f: si((t) => t !== tête) }),
      );

      const têteMaintenant = await pTêteMaintenant;
      await oublier();

      expect(têteMaintenant.length).to.be.greaterThan(0);
      expect(têteMaintenant).to.not.equal(tête);
    });

    it("appliquer fonction orbite", async () => {
      const orbite = appli.services["orbite"];

      const { bd, oublier } = await orbite.créerBd({ type: "keyvalue" });
      const résultat = await orbite.appliquerFonctionBdOrbite<
        KeyValueDatabase,
        "put"
      >({
        idBd: bd.address,
        fonction: "put",
        args: ["a", 2],
      });
      const données = await bd.all();

      await oublier();

      expect(données).to.deep.equal([
        { key: "a", value: 2, hash: données[0].hash },
      ]);
      expect(typeof résultat).to.equal("string");
    });
  });

  describe("signatures", function () {
    let dossier: string;
    let effacer: () => void;

    let appli: Appli<
      ServicesNécessairesOrbite & {
        orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
      }
    >;

    before(async () => {
      ({ dossier, effacer } = await dossierTempoPropre());
      appli = new Appli<
        ServicesNécessairesOrbite & {
          orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
        }
      >({
        services: {
          dossier: serviceDossier({ dossier }),
          journal: serviceJournal(),
          libp2p: serviceLibp2p(),
          hélia: serviceHéliaTest(),
          stockage: serviceStockage(),
          orbite: serviceOrbite(),
        },
      });
      await appli.démarrer();
    });

    after(async () => {
      await appli?.fermer();
      effacer?.();
    });

    it("signature valide", async () => {
      const orbite = appli.services["orbite"];

      const message = "Je suis un message";
      const signature = await orbite.signer({ message });
      const valide = await orbite.vérifierSignature({ signature, message });
      expect(valide).to.be.true();
    });

    it("signature invalide pour un autre message", async () => {
      const orbite = appli.services["orbite"];

      const message = "Je suis un message";
      const autreMessage = "Je suis un message!";
      const signature = await orbite.signer({ message });
      const valide = await orbite.vérifierSignature({
        signature,
        message: autreMessage,
      });
      expect(valide).to.be.false();
    });

    it("signature invalide si clef publique absente", async () => {
      const orbite = appli.services["orbite"];

      const message = "Je suis un message";
      const signature = await orbite.signer({ message });

      const valide = await orbite.vérifierSignature({
        // @ts-expect-error On fait exprès d'exclure la clef publique
        signature: { signature: signature.signature },
        message,
      });
      expect(valide).to.be.false();
    });
  });

  describe("fermeture", function () {
    let dossier: string;
    let effacer: () => void;

    let appli: Appli<
      ServicesNécessairesOrbite & {
        orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
      }
    >;

    before(async () => {
      ({ dossier, effacer } = await dossierTempoPropre());
      appli = new Appli<
        ServicesNécessairesOrbite & {
          orbite: ServiceOrbite<ServicesLibp2pNébuleuse>;
        }
      >({
        services: {
          dossier: serviceDossier({ dossier }),
          journal: serviceJournal(),
          libp2p: serviceLibp2p(),
          hélia: serviceHéliaTest(),
          stockage: serviceStockage(),
          orbite: serviceOrbite(),
        },
      });
      await appli.démarrer();
    });

    after(async () => {
      await appli?.fermer();
      effacer?.();
    });

    it("erreur ouverture si annulée", async () => {
      const orbite = appli.services["orbite"];
      await appli.fermer();

      await expect(
        orbite.créerBd({ type: "keyvalue" }),
      ).to.eventually.be.rejectedWith("Service orbite déjà fermé.");
    });
  });
});
