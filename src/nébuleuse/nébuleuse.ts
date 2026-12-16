import { join } from "path";
import { merge } from "ts-deepmerge";
import { isBrowser, isElectronRenderer } from "wherearewe";
import { BrowserLevel } from "browser-level";
import JSZip from "jszip";
import { fileSave } from "browser-fs-access";
import { Appli } from "./appli/appli.ts";
import { serviceJournal } from "./services/journal.ts";
import { serviceDossier } from "./services/dossier.ts";
import {
  serviceLibp2p,
  type OptionsServiceLibp2p,
  type ServicesLibp2pNébuleuse,
} from "./services/libp2p/libp2p.ts";
import { serviceHélia } from "./services/hélia.ts";
import { serviceStockage } from "./services/stockage.ts";
import {
  serviceOrbite,
  type OptionsServiceOrbite,
} from "./services/orbite/orbite.ts";
import {
  type OptionsServiceCompte,
  serviceCompte,
  type ServicesNécessairesCompte,
} from "./services/compte/compte.ts";
import {
  schémaDispositifs,
  serviceDispositifs,
  type ServiceDispositifs,
  type StructureDispositifs,
} from "./services/dispositifs.ts";
import {
  schémaProfil,
  type Profil,
  type StructureProfil,
} from "./services/profil.ts";
import {
  schémaRéseau,
  serviceRéseau,
  type ServiceRéseau,
  type StructureRéseau,
} from "./services/réseau/réseau.ts";
import { serviceProfil } from "./services/profil.ts";
import { serviceÉpingles, type ServiceÉpingles } from "./services/épingles.ts";
import { schémaServiceFavoris, serviceFavoris } from "./services/favoris.ts";
import type {
  ServiceFavoris,
  StructureServiceFavoris,
} from "./services/favoris.ts";
import type { ServiceOrbite, ServiceCompte } from "./services/index.ts";
import type { JSONSchemaType } from "ajv";
import type { OptionsServiceJournal } from "./services/journal.ts";

import type { OptionsServiceDossier } from "./services/dossier.ts";
import type { NestedValue } from "@orbitdb/nested-db";
import type {
  ConstructeursServicesAppli,
  OptionsAppli,
  ServicesAppli,
} from "../nébuleuse/appli/appli.ts";
import type { OptionsServiceHélia } from "./services/hélia.ts";
import type { PartielRécursif } from "@constl/interface";

export type StructureNébuleuse = {
  dispositifs: StructureDispositifs;
  profil: StructureProfil;
  réseau: StructureRéseau;
  favoris: StructureServiceFavoris;
};

export const schémaNébuleuse: JSONSchemaType<
  PartielRécursif<StructureNébuleuse>
> = {
  type: "object",
  properties: {
    dispositifs: schémaDispositifs,
    profil: schémaProfil,
    réseau: schémaRéseau,
    favoris: schémaServiceFavoris,
  },
};

export type ServicesNébuleuse<
  T extends StructureNébuleuse = StructureNébuleuse,
> = ServicesNécessairesCompte & {
  compte: ServiceCompte<T>;
  dispositifs: ServiceDispositifs;
  profil: Profil;
  réseau: ServiceRéseau;
  épingles: ServiceÉpingles;
  favoris: ServiceFavoris;
};

export const ERREUR_DUPLIQUÉS =
  "Une seule option parmi `orbite`, `hélia` ou `libp2p` peut être spécifiée dans les options.";

export const extraireOptionsHélia = <
  L extends ServicesLibp2pNébuleuse = ServicesLibp2pNébuleuse,
>(options: {
  orbite?: OptionsServiceOrbite<L>;
  hélia?: OptionsServiceHélia<L>;
}): OptionsServiceHélia<L> => {
  const { orbite } = options?.orbite || {};
  let { hélia } = options?.hélia || {};
  const { libp2p } = options?.hélia || {};

  if (orbite) {
    if (hélia) throw new Error(ERREUR_DUPLIQUÉS);
    hélia = orbite.ipfs;
  }
  if (hélia) {
    if (typeof hélia !== "function" && libp2p)
      throw new Error(ERREUR_DUPLIQUÉS);
  }

  return { hélia, libp2p };
};

export type OptionsNébuleuse<
  T extends { [clef: string]: NestedValue },
  L extends ServicesLibp2pNébuleuse = ServicesLibp2pNébuleuse,
> = {
  options?: Partial<OptionsAppli>;
  services?: {
    journal?: OptionsServiceJournal;
    dossier?: OptionsServiceDossier;
    libp2p?: OptionsServiceLibp2p;
    hélia?: OptionsServiceHélia<L>;
    orbite?: OptionsServiceOrbite<L>;
    // On n'inclut pas `StructureNébuleuse` dans `OptionsServiceCompte` car celle-ci est ajoutée dans l'initialisateur de `Nébuleuse`
    compte?: OptionsServiceCompte<T>;
  };
};

export class Nébuleuse<
  T extends { [clef: string]: NestedValue } = { [clef: string]: NestedValue },
  S extends ServicesAppli = ServicesAppli,
  L extends ServicesLibp2pNébuleuse = ServicesLibp2pNébuleuse,
> extends Appli<ServicesNébuleuse<StructureNébuleuse & T> & S> {
  orbite: ServiceOrbite;
  profil: Profil;
  compte: ServiceCompte<StructureNébuleuse & T>;
  réseau: ServiceRéseau;
  favoris: ServiceFavoris;

  constructor({
    services,
    options,
  }: {
    services?: ConstructeursServicesAppli<
      S & Partial<ServicesNébuleuse<StructureNébuleuse & T>>,
      ServicesNébuleuse<StructureNébuleuse & T>
    >;
    options?: OptionsNébuleuse<T, L>;
  }) {
    options = options || {};
    services = services ?? ({} as ConstructeursServicesAppli<S>);
    const hélia = extraireOptionsHélia(options?.services || {});

    if (!options.services) options.services = {};
    if (hélia) options.services.hélia = hélia;

    const optionsCompte: OptionsServiceCompte<StructureNébuleuse & T> = {
      ...options?.services.compte,
      schéma: merge(
        {},
        options.services.compte?.schéma || {},
        schémaNébuleuse,
      ) as JSONSchemaType<PartielRécursif<StructureNébuleuse & T>>,
    };

    super({
      // @ts-expect-error
      services: {
        dossier: serviceDossier(options?.services.dossier),
        journal: serviceJournal(options?.services.journal),
        stockage: serviceStockage(),
        libp2p: serviceLibp2p(options?.services.libp2p),
        hélia: serviceHélia(options?.services.hélia),
        orbite: serviceOrbite(options?.services.orbite),
        compte: serviceCompte<StructureNébuleuse & T>(optionsCompte),
        dispositifs: serviceDispositifs(),
        profil: serviceProfil(),
        réseau: serviceRéseau(),
        épingles: serviceÉpingles(),
        favoris: serviceFavoris(),
        ...services,
      } as ConstructeursServicesAppli<
        ServicesNébuleuse<StructureNébuleuse & T> & S
      >,
      options: options.options,
    });

    this.orbite = this.services["orbite"];

    this.compte = this.services["compte"];

    this.réseau = this.services["réseau"];
    this.profil = this.services["profil"];
    this.favoris = this.services["favoris"];
  }

  // Gestion compte local

  async exporter({ fichier }: { fichier?: string }): Promise<void> {
    if (typeof window !== "undefined" && window?.indexedDB) {
      const fichierZip = new JSZip();

      const bdsIndexées = await window.indexedDB.databases();
      for (const { name } of bdsIndexées) {
        if (!name) continue;
        const données: { [clef: string]: string } = {};
        const db = new BrowserLevel(name, { valueEncoding: "json" });
        for (const [key, value] of await db.iterator().all()) {
          données[key] = value;
        }
        fichierZip.file(name, JSON.stringify(données));
      }
      const contenu = await fichierZip.generateAsync({ type: "blob" });

      await fileSave(contenu, {
        fileName: fichier || `${this.options.nomAppli}.zip`,
      });
    } else {
      const { zip } = await import("zip-a-folder");

      const dossier = await this.services.dossier.dossier();

      if (!fichier) {
        const { getDownloadsFolder } = await import("platform-folders");
        const { nomAppli } = this.options;
        fichier = join(getDownloadsFolder(), `${nomAppli}.zip`);
      }
      await zip(dossier, fichier);
    }
  }

  async effacer(): Promise<void> {
    const dossier = await this.services["dossier"].dossier();

    await this.fermer();

    if (isElectronRenderer || isBrowser) {
      if (typeof indexedDB !== "undefined" && indexedDB.databases) {
        const indexedDbDatabases = await indexedDB.databases();
        indexedDbDatabases.map((bd) => {
          if (bd.name) indexedDB.deleteDatabase(bd.name);
        });
      } else {
        const journal = this.services["journal"];
        journal.écrire({ message: "On n'a pas pu effacer le compte local." });
      }
    } else {
      const fs = await import("fs");
      fs.rmSync(dossier, { recursive: true });
    }
  }
}
