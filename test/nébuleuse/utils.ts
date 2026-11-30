import path from "path";
import {
  créerHéliasTest,
  dossierTempoPropre,
  obtenirAdresseRelai,
  toutesConnectées,
} from "@constl/utils-tests";
import { merge } from "ts-deepmerge";
import { Nébuleuse } from "../../src/nébuleuse/nébuleuse.ts";
import {
  obtenirOptionsLibp2pLocal,
  serviceHéliaTest,
} from "./services/utils.ts";
import type {
  ServiceHéliaTest,
  ServicesLibp2pNébuleuseLocale,
} from "./services/utils.ts";
import type { Libp2p } from "libp2p";
import type { NestedValue } from "@orbitdb/nested-db";
import type {
  OptionsNébuleuse,
  ServicesNébuleuse,
  StructureNébuleuse,
} from "../../src/nébuleuse/nébuleuse.ts";
import type {
  ConstructeursServicesAppli,
  ServicesAppli,
} from "../../src/nébuleuse/appli/appli.ts";

import type { ServicesLibp2pNébuleuse } from "../../src/nébuleuse/services/libp2p/libp2p.ts";
import type { Oublier } from "@constl/interface";

export class NébuleuseTest<
  T extends { [clef: string]: NestedValue } = Record<string, never>,
  S extends ServicesAppli = ServicesAppli,
> extends Nébuleuse<T, S, ServicesLibp2pNébuleuse> {
  constructor({
    services,
    options,
  }: {
    services?: ConstructeursServicesAppli<
      S,
      ServicesNébuleuse<T & StructureNébuleuse>
    >;
    options?: Omit<OptionsNébuleuse<T, ServicesLibp2pNébuleuse>, "libp2p">;
  } = {}) {
    super({
      services: {
        ...(services || {}),
        hélia: serviceHéliaTest(options?.services?.hélia),
      } as ConstructeursServicesAppli<
        S & {
          hélia?: ServiceHéliaTest;
        }
      >,
      options,
    });
  }
}

export const connecterNébuleuses = async <
  T extends { [clef: string]: NestedValue },
  S extends ServicesAppli = ServicesAppli,
>(
  nébuleuses: Nébuleuse<T, S>[],
) => {
  const libp2ps: Libp2p<ServicesLibp2pNébuleuse>[] = [];
  for (const nébuleuse of nébuleuses) {
    libp2ps.push(await nébuleuse.services.libp2p.libp2p());
  }
  await toutesConnectées(libp2ps, {
    adresseRelai: obtenirAdresseRelai(),
  });
};

export const créerNébuleusesTest = async <
  T extends { [clef: string]: NestedValue } = Record<string, never>,
  S extends ServicesAppli = ServicesAppli,
>({
  n,
  services,
  options,
  persistante = false,
}: {
  n: number;
  services?: ConstructeursServicesAppli<
    S,
    ServicesNébuleuse<T & StructureNébuleuse>
  >;
  options?:
    Omit<OptionsNébuleuse<T, ServicesLibp2pNébuleuse>, "libp2p"> | undefined;
  persistante?: boolean;
}): Promise<{
  nébuleuses: NébuleuseTest<T, S>[];
  fermer: Oublier;
}> => {
  options ??= {};
  options.services ??= {};

  let dossierBase: string;
  let effacer: () => void;
  if (!options.services.dossier?.dossier) {
    ({ dossier: dossierBase, effacer } = await dossierTempoPropre());
  } else {
    dossierBase = options.services.dossier.dossier;
    effacer = () => {};
  }

  const nébuleuses: NébuleuseTest<T, S>[] = [];

  const { hélias } = await créerHéliasTest({
    n,
    dossier: persistante ? dossierBase : undefined,
  });
  for (const i in [...Array(n).entries()]) {
    const dossier = path.join(dossierBase, String(i));
    const nébuleuse = new NébuleuseTest<T, S>({
      services,
      options: merge({}, options, {
        services: { dossier: { dossier }, hélia: { hélia: hélias[i] } },
      }),
    });
    nébuleuses.push(nébuleuse);
  }

  // @ts-expect-error Aucune idée du problème. Une boucle `for` fonctionne sans se plaindre
  await Promise.all(nébuleuses.map((c) => c.démarrer()));

  await connecterNébuleuses(nébuleuses);

  const fermer = async () => {
    await Promise.allSettled(nébuleuses.map((c) => c.fermer()));
    effacer?.();
  };

  return {
    nébuleuses,
    fermer,
  };
};

export const créerNébuleusesLocales = async <
  T extends { [clef: string]: NestedValue } = Record<string, never>,
>({
  n,
  options,
}: {
  n: number;
  options?:
    | Omit<OptionsNébuleuse<T, ServicesLibp2pNébuleuseLocale>, "libp2p">
    | undefined;
}): Promise<{
  nébuleuses: Nébuleuse<T, ServicesAppli, ServicesLibp2pNébuleuseLocale>[];
  fermer: Oublier;
}> => {
  options ??= {};
  options.services ??= {};
  options.options ??= {};
  options.options.mode ??= "dév";

  let dossierBase: string;
  let effacer: () => void;
  if (!options.services.dossier?.dossier) {
    ({ dossier: dossierBase, effacer } = await dossierTempoPropre());
  } else {
    dossierBase = options.services.dossier.dossier;
    effacer = () => {};
  }

  const nébuleuses: Nébuleuse<
    T,
    ServicesAppli,
    ServicesLibp2pNébuleuseLocale
  >[] = [];

  for (const i in [...Array(n).entries()]) {
    const dossier = path.join(dossierBase, String(i));
    const nébuleuse = new Nébuleuse({
      options: merge({}, options, {
        services: {
          dossier: { dossier },
          hélia: { libp2p: obtenirOptionsLibp2pLocal() },
        },
      }),
    });
    nébuleuses.push(nébuleuse);
  }

  await Promise.all(nébuleuses.map((c) => c.démarrer()));

  const fermer = async () => {
    await Promise.allSettled(nébuleuses.map((c) => c.fermer()));
    effacer?.();
  };

  return {
    nébuleuses,
    fermer,
  };
};
