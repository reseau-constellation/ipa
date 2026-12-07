import {
  ComposedStorage,
  Entry,
  IPFSBlockStorage,
  LRUStorage,
  type IdentitiesType,
  type LogEntry,
  type OrbitDB,
  type Storage,
} from "@orbitdb/core";
import * as Block from "multiformats/block";
import { base58btc } from "multiformats/bases/base58";
import { sha256 } from "multiformats/hashes/sha2";
import * as dagCbor from "@ipld/dag-cbor";
import { MODÉRATRICE, type Rôle, rôles } from "@constl/interface/accès";
import { mandatOrbite } from "../../orbite/mandat.ts";
import { estErreurAvortée, pSignal } from "../../../utils.ts";
import { AccèsParComptes } from "./compte.ts";

export const nomType = "contrôleur-accès-nébuleuse";

const codec = dagCbor;
const hasher = sha256;
const hashStringEncoding = base58btc;

const premierModérateur = async ({
  stockage,
  type,
  params,
  signal,
}: {
  stockage: Storage;
  type: string;
  params: { écriture: string };
  signal?: AbortSignal;
}) => {
  const manifest = {
    type,
    ...params,
  };
  const { cid, bytes } = await Block.encode({ value: manifest, codec, hasher });
  const hash = cid.toString(hashStringEncoding);
  await stockage.put(hash, bytes, signal);
  return hash;
};

const ContrôleurAccès =
  ({
    écriture,
    storage: stockage,
  }: { écriture?: string; storage?: Storage } = {}) =>
  async ({
    orbitdb,
    identities,
    address,
    signal,
  }: {
    orbitdb: OrbitDB;
    identities: IdentitiesType;
    address?: string;
    signal?: AbortSignal;
  }) => {
    orbitdb = mandatOrbite(orbitdb);

    const stockageFinal =
      stockage ??
      (await ComposedStorage(
        await LRUStorage({ size: 1000 }),
        await IPFSBlockStorage({ ipfs: orbitdb.ipfs, pin: true }),
      ));
    écriture = écriture ?? orbitdb.identity.id;

    const accès = new AccèsParComptes({ orbite: orbitdb });
    const signaleurFermeture = new AbortController();

    if (address) {
      const octetsManifest = await stockageFinal.get(
        address.replaceAll(`/${nomType}/`, ""),
        signal,
      );
      const { value } = await Block.decode({
        bytes: octetsManifest,
        codec,
        hasher,
      });
      ({ écriture } = value as { écriture: string });
    } else {
      address = await premierModérateur({
        stockage: stockageFinal,
        type: nomType,
        params: { écriture },
        signal,
      });
      address = `/${nomType}/${address}`;
    }

    // Ajouter la première modératrice
    try {
      await accès.autoriser({ id: écriture, rôle: MODÉRATRICE, signal });
      // Ici, on n'a pas besoin d'attendre le signal, parce qu'il y a que l'autorisation ci-dessus
      // dans la queue de tâches d'`accès` et cette demande d'autorisation est annulée par le signal.
      await accès.àJour();
    } catch (e) {
      await accès.fermer();
      throw e;
    }

    const canAppend = async (entry: LogEntry): Promise<boolean> => {
      // Pour l'instant, on ne peut qu'ajouter (et non révoquer) des membres
      if (entry.payload.op !== "PUT" || !entry.payload.value) return false;

      const identitéSignataire = await identities.getIdentity(
        entry.identity,
        signaleurFermeture.signal,
      );
      if (!identitéSignataire) {
        return false;
      }
      const { id } = identitéSignataire;

      // Vérifier l'identité
      if (!(await identities.verifyIdentity(identitéSignataire))) return false;

      // Vérifier que la signataire est une modératrice
      if (!(await seraÉventuellementUneModératrice(id, entry))) return false;

      const { key: idAjout, value: rôle } = entry.payload as {
        key: string;
        value: Rôle;
      };

      const rôleValide = rôles.includes(rôle as Rôle);
      if (!rôleValide) return false;

      // Si on a ajouté une modératrice, elle aussi pourra ajouter d'autres membres ou modératrices
      if (rôle === MODÉRATRICE) {
        await accès.autoriser({
          id: idAjout,
          rôle: MODÉRATRICE,
          signal: signaleurFermeture.signal,
        });
      }

      // Qu'il s'agisse d'un membre ou d'une modératrice, on accepte la demande d'édition des données
      return true;
    };

    // Cette fonction est nécessaire dans le cas où on n'a pas encore reçu les
    // entrées qui approuveront la signataire en tant que modératrice
    // Elle permet aussi de regénérer notre liste de modératrices sous `accès`
    // lors de la réouverture de la bd.
    const seraÉventuellementUneModératrice = async (
      id: string,
      entry: LogEntry,
    ): Promise<boolean> => {
      if (await accès.estUneModératrice(id)) return true;

      const prochains = entry.next;

      // On itère à travers les entrées précédentes
      for (const prochain of prochains) {
        const octets = await stockageFinal.get(
          prochain,
          signaleurFermeture.signal,
        );
        const prochaineEntrée = await Entry.decode(octets);
        const prochaineValide = await canAppend(prochaineEntrée);

        if (prochaineValide) {
          if (await accès.estUneModératrice(id)) return true;
        }
      }
      return false;
    };

    const close = async () => {
      signaleurFermeture.abort();
      await accès.fermer();
    };

    return {
      // Propriétés nécessaires pour OrbitDB
      type: nomType,
      address,
      canAppend,
      close,

      // Propriétés propres
      écriture,
    };
  };

ContrôleurAccès.type = nomType;
export { ContrôleurAccès };
