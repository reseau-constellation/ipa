import {
  faisRien,
  ignorerNonDéfinis,
  suivreDeFonctionListe,
  traduire,
} from "@constl/utils-ipa";
import { Tableaux } from "../tableaux.ts";
import { cacheSuivi } from "../nébuleuse/cache.ts";
import type { AccesseurService } from "../recherche/types.ts";
import type { ServicesNécessairesTableaux } from "../tableaux.ts";
import type {
  Suivi,
  Oublier,
  PartielRécursif,
  TraducsTexte,
} from "@constl/interface";
import type { Nuées } from "./nuées.ts";
import type { FonctionValidation } from "../règles.ts";
import type { Bds } from "../bds/bds.ts";
import type {
  InfoColonne,
  InfoColonneAvecCatégorie,
} from "@constl/interface/tableaux";
import type { RègleColonne } from "@constl/interface/règles";
import type {
  ValeurAscendance,
  DonnéesRangéeNuée,
  Héritage,
  FiltresBds,
  FiltresDonnées,
  DonnéesTableauNuéeExportées,
  DonnéesRangéeNuéeExportée,
} from "@constl/interface/nuées";
import type { InfoAuteur } from "@constl/interface/objets";

export type ServicesNécessairesTableauxNuées = ServicesNécessairesTableaux & {
  bds: Bds;
  nuées: Nuées;
};

export class TableauxNuées extends Tableaux {
  service: AccesseurService<ServicesNécessairesTableauxNuées>;

  constructor({
    service,
  }: {
    service: AccesseurService<ServicesNécessairesTableauxNuées>;
  }) {
    super({ service });
    this.service = service;
  }

  // Noms

  async suivreNoms({
    idStructure,
    idTableau,
    f,
  }: {
    idStructure: string;
    idTableau: string;
    f: Suivi<TraducsTexte>;
  }): Promise<Oublier> {
    return await this.service("nuées").suivreDeParents<TraducsTexte>({
      idNuée: idStructure,
      f: async (noms) =>
        await f(Object.assign({}, ...noms.map(({ val }) => val))),
      fParents: async ({ idNuée, f }) =>
        await super.suivreNoms({
          idStructure: idNuée,
          idTableau,
          f: ignorerNonDéfinis(f),
        }),
    });
  }

  // Colonnes

  async suivreSourceColonnes({
    idStructure,
    idTableau,
    f,
  }: {
    idStructure: string;
    idTableau: string;
    f: Suivi<ValeurAscendance<InfoColonne>[]>;
  }): Promise<Oublier> {
    return await this.service("nuées").suivreDeParents<InfoColonne[]>({
      idNuée: idStructure,
      f: async (cols) => {
        const colonnes = cols
          .map((c) => c.val.map((v) => ({ val: v, source: c.source })))
          .flat();

        // Enlever les dupliqués (https://stackoverflow.com/questions/2218999/how-can-i-remove-all-duplicates-from-an-array-of-objects)
        return await f(
          colonnes.filter(
            (c, index) =>
              colonnes.findIndex((x) => x.val.id === c.val.id) === index,
          ),
        );
      },
      fParents: async ({ idNuée, f }) =>
        await super.suivreColonnes({
          idStructure: idNuée,
          idTableau,
          f: ignorerNonDéfinis(f),
        }),
    });
  }

  async suivreColonnes({
    idStructure,
    idTableau,
    f,
  }: {
    idStructure: string;
    idTableau: string;
    f: Suivi<InfoColonne[] | undefined>;
  }): Promise<Oublier> {
    const bds = this.service("bds");
    if (bds.identifiantValide({ identifiant: idStructure }))
      return await bds.tableaux.suivreColonnes({
        idStructure,
        idTableau,
        f,
      });

    return await this.suivreSourceColonnes({
      idStructure,
      idTableau,
      f: async (colonnes) => await f(colonnes.map((c) => c.val)),
    });
  }

  // Règles

  async suivreRègles({
    idStructure,
    idTableau,
    f,
  }: {
    idStructure: string;
    idTableau: string;
    f: Suivi<RègleColonne[]>;
  }): Promise<Oublier> {
    const enleverDupliquées = (règles: RègleColonne[]): RègleColonne[] => {
      // Nécessaire pour dédupliquer les règles provonenant des variables,
      // lesquelles seront présentes sur chacune des nuées ascendantes.
      const déjàVues = new Set<string>();

      return règles.filter((r) => {
        if (déjàVues.has(r.règle.id)) return false;
        déjàVues.add(r.règle.id);
        return true;
      });
    };

    return await this.service("nuées").suivreDeParents<RègleColonne[]>({
      idNuée: idStructure,
      f: async (règles) => {
        await f(enleverDupliquées(règles.map((r) => r.val).flat()));
      },
      fParents: async ({ idNuée, f }) =>
        await super.suivreRègles({
          idStructure: idNuée,
          idTableau,
          f,
        }),
    });
  }

  // Données

  @cacheSuivi
  async suivreDonnées({
    idStructure,
    idTableau,
    f,
    héritage,
    filtresBds,
    filtresDonnées = { exclureAvecDifférencesTableaux: ["variableColonne"] },
    clefsSelonVariables,
  }: {
    idStructure: string;
    idTableau: string;
    f: Suivi<DonnéesRangéeNuée[]>;
    héritage?: Héritage;
    filtresBds?: FiltresBds;
    filtresDonnées?: FiltresDonnées;
    clefsSelonVariables?: boolean;
  }): Promise<Oublier> {
    const bds = this.service("bds");

    const suivreBds = async ({
      fSuivreRacine,
    }: {
      fSuivreRacine: Suivi<string[]>;
    }) =>
      await suivreDeFonctionListe({
        fListe: async ({ fSuivreRacine }) =>
          await this.service("nuées").suivreBds({
            idNuée: idStructure,
            f: fSuivreRacine,
            héritage,
            filtres: filtresBds,
          }),
        fBranche: async ({ id: idBd, fSuivreBranche }) => {
          if (filtresDonnées?.exclureAvecDifférencesTableaux) {
            // Il faut appeler ça ici au cas où la nuée ne serait
            // pas disponible.
            await fSuivreBranche(idBd);
            return await this.suivreDifférencesAvecTableau({
              tableau: {
                idStructure: idBd,
                idTableau,
              },
              tableauRéf: {
                idStructure,
                idTableau,
              },
              f: async (différences) => {
                if (
                  différences.some((d) =>
                    filtresDonnées.exclureAvecDifférencesTableaux?.includes(
                      d.type,
                    ),
                  )
                )
                  await fSuivreBranche(undefined);
                else await fSuivreBranche(idBd);
              },
            });
          } else {
            await fSuivreBranche(idBd);
            return faisRien;
          }
        },
        f: fSuivreRacine,
      });

    return await suivreDeFonctionListe({
      fListe: suivreBds,
      fBranche: async ({
        id: idBd,
        fSuivreBranche,
      }: {
        id: string;
        fSuivreBranche: Suivi<DonnéesRangéeNuée[]>;
      }) => {
        const info: {
          données?: Omit<DonnéesRangéeNuée, "auteurs">[];
          règles?: FonctionValidation[];
          auteurs?: InfoAuteur[];
        } = {};

        const fFinale = async () => {
          const { données, règles, auteurs } = info;
          if (données && auteurs) {
            const donnéesAvecAuteurs = données.map((d) => ({ ...d, auteurs }));
            if (filtresDonnées.exclureAvecErreursDonnées && règles) {
              const idsDonnéesErronnées = règles
                .map((r) => r(données.map((d) => d.données)))
                .flat()
                .map((e) => e.id);
              return await fSuivreBranche(
                donnéesAvecAuteurs.filter(
                  (d) => !idsDonnéesErronnées.includes(d.données.id),
                ),
              );
            } else {
              return await fSuivreBranche(donnéesAvecAuteurs);
            }
          }
        };
        const àOublier: Oublier[] = [];
        if (filtresDonnées?.exclureAvecErreursDonnées) {
          const oublierValidateursDonnées = await this.suivreValidateursDonnées(
            {
              idStructure,
              idTableau,
              f: async (règles) => {
                info.règles = règles;
                await fFinale();
              },
              résolveurDonnéesCatégorie: bds.tableaux.suivreDonnées.bind(
                bds.tableaux,
              ),
            },
          );
          àOublier.push(oublierValidateursDonnées);
        }

        const oublierDonnées = await bds.tableaux.suivreDonnées({
          idStructure: idBd,
          idTableau,
          f: async (données) => {
            info.données = données.map((d) => ({ idBd, données: d }));
            await fFinale();
          },
          clefsSelonVariables,
        });
        àOublier.push(oublierDonnées);

        const oublierAuteurs = await bds.suivreAuteurs({
          idBd,
          f: async (auteurs) => {
            info.auteurs = auteurs;
            await fFinale();
          },
        });
        àOublier.push(oublierAuteurs);

        return async () => {
          await Promise.allSettled(àOublier.map((f) => f()));
        };
      },
      f,
    });
  }

  // Exportation

  async suivreDonnéesExportation({
    idStructure,
    idTableau,
    langues = [],
    f,
    héritage,
    filtresBds,
    filtresDonnées,
  }: {
    idStructure: string;
    idTableau: string;
    langues?: string[] | false;
    f: Suivi<DonnéesTableauNuéeExportées>;
    héritage?: Héritage;
    filtresBds?: FiltresBds;
    filtresDonnées?: FiltresDonnées;
  }): Promise<Oublier> {
    const variables = this.service("variables");

    const info: {
      nomsTableau?: { [clef: string]: string };
      nomsVariables?: { [idVar: string]: TraducsTexte };
      colonnes?: InfoColonneAvecCatégorie[];
      données?: DonnéesRangéeNuée[];
      traducs?: { [clef: string]: PartielRécursif<TraducsTexte> };
    } = {};
    const fsOublier: Oublier[] = [];

    const fFinale = async () => {
      const { colonnes, données, nomsTableau, nomsVariables, traducs } = info;
      if (données) {
        const nomsColonnes: { [idColonne: string]: string } =
          Object.fromEntries(
            (colonnes || []).map((c) => {
              const nomVar =
                langues && c.variable && nomsVariables?.[c.variable]
                  ? traduire(nomsVariables[c.variable], langues) || c.id
                  : c.id;
              return [c.id, nomVar];
            }),
          );
        const documentsMédias: Set<string> = new Set();

        const donnéesFormattées: DonnéesRangéeNuéeExportée[] =
          await Promise.all(
            données.map(async ({ idBd, données: { données, id }, auteurs }) => {
              const donnéesFormattées = await this.formaterÉlément({
                élément: données,
                documentsMédias,
                colonnes,
                langues,
                traducs,
              });
              return {
                idBd,
                données: {
                  id,
                  données: Object.fromEntries(
                    Object.entries(donnéesFormattées).map(
                      ([idCol, données]) => [
                        nomsColonnes[idCol] || idCol,
                        données,
                      ],
                    ),
                  ),
                },
                auteurs: auteurs
                  .filter((a) => a.accepté)
                  .map((a) => a.idCompte),
              };
            }),
          );

        const nomTableau =
          langues && nomsTableau
            ? traduire(nomsTableau, langues) || idTableau
            : idTableau;

        return await f({
          nomTableau,
          données: donnéesFormattées,
          documentsMédias,
        });
      }
    };

    const oublierTraducs = await this.suivreTraductionsValeurs({
      idStructure,
      idTableau,
      f: async (traducs) => {
        info.traducs = traducs;
        await fFinale();
      },
    });
    fsOublier.push(oublierTraducs);

    if (langues) {
      const oublierNomsTableaux = await this.suivreNoms({
        idStructure,
        idTableau,
        f: async (noms) => {
          info.nomsTableau = noms;
          await fFinale();
        },
      });
      fsOublier.push(oublierNomsTableaux);

      const oublierNomsVariables = await suivreDeFonctionListe({
        fListe: async ({
          fSuivreRacine,
        }: {
          fSuivreRacine: (éléments: string[]) => Promise<void>;
        }) =>
          await this.suivreVariables({
            idStructure,
            idTableau,
            f: fSuivreRacine,
          }),
        fBranche: async ({
          id,
          fSuivreBranche,
        }: {
          id: string;
          fSuivreBranche: Suivi<{
            idVar: string;
            noms?: TraducsTexte;
          }>;
        }): Promise<Oublier> => {
          return await variables.suivreNoms({
            idVariable: id,
            f: async (noms) => await fSuivreBranche({ idVar: id, noms }),
          });
        },
        f: async (noms: { idVar: string; noms: TraducsTexte }[]) => {
          info.nomsVariables = Object.fromEntries(
            noms.map((n) => [n.idVar, n.noms]),
          );
          await fFinale();
        },
      });
      fsOublier.push(oublierNomsVariables);
    }

    const oublierColonnes = await this.suivreCatégoriesColonnes({
      idStructure,
      idTableau,
      f: async (cols) => {
        info.colonnes = cols;
        await fFinale();
      },
    });
    fsOublier.push(oublierColonnes);

    const oublierDonnées = await this.suivreDonnées({
      idStructure,
      idTableau,
      héritage,
      filtresBds,
      filtresDonnées,
      f: async (données) => {
        info.données = données;
        await fFinale();
      },
    });
    fsOublier.push(oublierDonnées);

    return async () => {
      await Promise.allSettled(fsOublier.map((f) => f()));
    };
  }
}
