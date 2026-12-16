import { peerIdFromString } from "@libp2p/peer-id";
import { multiaddr } from "@multiformats/multiaddr";
import { ServiceAppli } from "../../appli/index.ts";
import { STATUTS } from "../../appli/consts.ts";

import type { Libp2p } from "libp2p";
import type { Identify, IdentifyPush } from "@libp2p/identify";
import type { GossipSub } from "@libp2p/gossipsub";
import type { PeerId, PeerUpdate, ServiceMap } from "@libp2p/interface";
import type { OptionsAppli } from "../../appli/appli.ts";
import type { Ping } from "@libp2p/ping";
import type { ServiceHélia, ServicesNécessairesHélia } from "../hélia.ts";
import type { ServiceJournal } from "../journal.ts";
import type { Suivi, Oublier } from "@constl/interface";
import { SUJETS_PUBSUB_DÉCOUVERTE_PAIRS } from "./config/index.ts";

export type ServicesLibp2pNébuleuse = {
  identify: Identify;
  identifyPush: IdentifyPush;
  pubsub: GossipSub;
  ping: Ping;
} & ServiceMap;

export interface OptionsServiceLibp2p {
  a?: number;
}

export type ServicesNécessairesLibp2p<
  L extends ServicesLibp2pNébuleuse = ServicesLibp2pNébuleuse,
> = ServicesNécessairesHélia & {
  hélia: ServiceHélia<L>;
  journal: ServiceJournal;
};

type RetourDémarrageLibp2p<L extends ServicesLibp2pNébuleuse> = {
  libp2p?: Libp2p<L>;
  oublierReconnecteur?: () => void;
  oublierÉvénements: () => void;
};

export class ServiceLibp2p<
  L extends ServicesLibp2pNébuleuse = ServicesLibp2pNébuleuse,
> extends ServiceAppli<
  "libp2p",
  ServicesNécessairesLibp2p<L>,
  RetourDémarrageLibp2p<L>,
  OptionsServiceLibp2p
> {
  signaleurArrêt: AbortController;

  constructor({
    services,
    options,
  }: {
    services: ServicesNécessairesLibp2p<L>;
    options: OptionsServiceLibp2p & OptionsAppli;
  }) {
    super({
      clef: "libp2p",
      services,
      dépendances: ["stockage", "dossier", "hélia", "journal"],
      options,
    });

    this.signaleurArrêt = new AbortController();
  }

  async démarrer() {
    // Réinitialiser le signaleur, mais uniquement si nécessaire.
    if (this.signaleurArrêt.signal.aborted)
      this.signaleurArrêt = new AbortController();

    const libp2p = (await this.service("hélia").hélia()).libp2p;

    const déconnecterWebRTC = async ({
      detail: idPair,
    }: {
      detail: PeerId;
    }) => {
      const connexions = libp2p
        .getConnections()
        .filter(
          (c) =>
            c.remoteAddr
              .toString()
              .includes(`${idPair.toString()}/p2p-circuit/`) ||
            c.remoteAddr.toString().startsWith("/webrtc/p2p/"),
        );
      await Promise.allSettled(connexions.map((c) => c.close()));
    };

    libp2p.addEventListener("peer:disconnect", déconnecterWebRTC);

    const oublierÉvénements = () => {
      clearInterval(chrono)
      libp2p.removeEventListener("peer:disconnect", déconnecterWebRTC);
    };
    const monId = libp2p.peerId.toString();
    const chrono = setInterval(()=>{
      SUJETS_PUBSUB_DÉCOUVERTE_PAIRS.forEach(sujet=>{
        const souscrits = libp2p.services.pubsub.getSubscribers(sujet)
        console.log("pubsub:souscrits", monId, {sujet, souscrits: souscrits.map(s=>s.toString())});
        if (!souscrits.length){
          console.log("pubsub:souscrits - reconnexion", libp2p.getPeers().map(p=>p.toString()))
          libp2p.services.pubsub.unsubscribe(sujet)
          libp2p.services.pubsub.subscribe(sujet)
          const souscrits = libp2p.services.pubsub.getSubscribers(sujet)
          console.log("pubsub:souscrits - après reconnexion", monId, {sujet, souscrits: souscrits.map(s=>s.toString())});
        }
      })
    }, 10000)
    

    if (this.estDémarré === false)
      this.estDémarré = {
        oublierÉvénements,
      };

    return await super.démarrer();
  }

  async libp2p(): Promise<Libp2p<L>> {
    return (await this.service("hélia").hélia()).libp2p;
  }

  async suivreMesAdresses({ f }: { f: Suivi<string[]> }): Promise<Oublier> {
    const libp2p = await this.libp2p();
    const adressesActuelles = libp2p.getMultiaddrs().map((a) => a.toString());
    await f(adressesActuelles);

    const fSuivi = async (é: CustomEvent<PeerUpdate>) => {
      const adresses = é.detail.peer.addresses.map((a) =>
        a.multiaddr.toString(),
      );
      await f(adresses);
    };

    // À faire : implémenter avec appelerLorsque()
    libp2p.addEventListener("self:peer:update", fSuivi);
    return async () => libp2p.removeEventListener("self:peer:update", fSuivi);
  }

  async découvrirAdressesPair({
    idPair,
    adresses,
  }: {
    idPair: string;
    adresses: string[];
  }): Promise<void> {
    const libp2p = await this.libp2p();
    libp2p.peerStore.merge(peerIdFromString(idPair), {
      multiaddrs: adresses.map((a) => multiaddr(a)),
    });
  }

  async signalerPair({ idPair }: { idPair: string }): Promise<void> {
    const libp2p = await this.libp2p();
    await libp2p.dial(peerIdFromString(idPair));
  }

  async fermer(): Promise<void> {
    const { libp2p, oublierReconnecteur, oublierÉvénements } =
      await this.démarré();
    this.statut = STATUTS.FERMETURE_EN_COURS;

    this.signaleurArrêt.abort("Fermeture");

    oublierÉvénements();
    oublierReconnecteur?.();

    // Uniquement fermer libp2p s'il n'a pas été fourni dans les options
    if (libp2p) await libp2p.stop();

    await super.fermer();
  }
}

export const serviceLibp2p =
  <L extends ServicesLibp2pNébuleuse = ServicesLibp2pNébuleuse>(
    optionsLibp2p?: OptionsServiceLibp2p,
  ) =>
  ({
    options,
    services,
  }: {
    options: OptionsAppli;
    services: ServicesNécessairesLibp2p<L>;
  }) => {
    return new ServiceLibp2p<L>({
      services,
      options: { ...optionsLibp2p, ...options },
    });
  };
