// short and long are authored in en_US; the other locales are careful
// translations of that text. They describe which chain the node follows and
// what it is for, so a change to the English must be carried into every locale
// in the same commit, and a reported mistranslation fixed as a bug.
// torDescription below is upstream's.
const shortEn =
  'A pruned Bitcoin Knots node for the SHA256 chain, to run beside your main node'

const longEn =
  "Bitcoin Knots for the SHA256 chain, the chain Bitcoin Core follows, as a second node beside your existing Bitcoin or Bitcoin Knots service. It has its own id, its own ports and its own data, and it is pruned by default so both nodes fit on one machine. Run it when you want a node with Knots' policy defaults without replacing the node your other services depend on, or pair it with Datum Gateway (SHA256) Companion to mine this chain. Pruned nodes still serve dependents: an RPC proxy in front of the node fetches any pruned block from peers on demand. An I2P router runs beside it. It follows Bitcoin Knots SHA256 releases (Bitcoin Knots' patch series maintained on top of Bitcoin Core for the SHA256 chain) in lock-step with the drop-in Bitcoin Knots SHA256 package."

export const short = {
  en_US: shortEn,
  es_ES:
    'Un nodo Bitcoin Knots podado para la cadena SHA256, para ejecutar junto a su nodo principal',
  de_DE:
    'Ein gekürzter (pruned) Bitcoin-Knots-Knoten für die SHA256-Chain, der neben Ihrem Hauptknoten läuft',
  pl_PL:
    'Przycięty węzeł Bitcoin Knots dla łańcucha SHA256, działający obok Twojego głównego węzła',
  fr_FR:
    'Un nœud Bitcoin Knots élagué pour la chaîne SHA256, à faire tourner à côté de votre nœud principal',
}

export const long = {
  en_US: longEn,
  es_ES:
    'Bitcoin Knots para la cadena SHA256, la cadena que sigue Bitcoin Core, como segundo nodo junto a su servicio Bitcoin o Bitcoin Knots existente. Tiene su propio identificador, sus propios puertos y sus propios datos, y está podado de forma predeterminada para que ambos nodos quepan en una sola máquina. Úselo cuando quiera un nodo con los valores de política predeterminados de Knots sin reemplazar el nodo del que dependen sus otros servicios, o combínelo con Datum Gateway (SHA256) Companion para minar esta cadena. Los nodos podados siguen sirviendo a sus dependientes: un proxy RPC delante del nodo obtiene de los pares cualquier bloque podado cuando se necesita. Junto a él funciona un enrutador I2P. Sigue las versiones de Bitcoin Knots SHA256 (la serie de parches de Bitcoin Knots mantenida sobre Bitcoin Core para la cadena SHA256) al mismo ritmo que el paquete Bitcoin Knots SHA256 de reemplazo directo.',
  de_DE:
    'Bitcoin Knots für die SHA256-Chain, der Chain, der Bitcoin Core folgt, als zweiter Knoten neben Ihrem bestehenden Bitcoin- oder Bitcoin-Knots-Dienst. Er hat eine eigene ID, eigene Ports und eigene Daten und ist standardmäßig gekürzt (pruned), sodass beide Knoten auf ein Gerät passen. Nutzen Sie ihn, wenn Sie einen Knoten mit den Richtlinien-Standardwerten von Knots möchten, ohne den Knoten zu ersetzen, von dem Ihre anderen Dienste abhängen, oder kombinieren Sie ihn mit Datum Gateway (SHA256) Companion, um diese Chain zu minen. Gekürzte Knoten bedienen weiterhin abhängige Dienste: Ein RPC-Proxy vor dem Knoten ruft jeden gekürzten Block bei Bedarf von Peers ab. Daneben läuft ein I2P-Router. Er folgt den Versionen von Bitcoin Knots SHA256 (der Patch-Reihe von Bitcoin Knots, gepflegt auf Basis von Bitcoin Core für die SHA256-Chain) im Gleichschritt mit dem Bitcoin-Knots-SHA256-Paket, das den bitcoind-Dienst ersetzt.',
  pl_PL:
    'Bitcoin Knots dla łańcucha SHA256, za którym podąża Bitcoin Core, jako drugi węzeł obok istniejącej usługi Bitcoin lub Bitcoin Knots. Ma własny identyfikator, własne porty i własne dane, a domyślnie jest przycięty, aby oba węzły zmieściły się na jednym urządzeniu. Użyj go, gdy chcesz mieć węzeł z domyślnymi zasadami Knots bez zastępowania węzła, od którego zależą Twoje inne usługi, albo połącz go z Datum Gateway (SHA256) Companion, aby kopać ten łańcuch. Przycięte węzły nadal obsługują zależne usługi: proxy RPC przed węzłem pobiera od peerów każdy przycięty blok, gdy jest potrzebny. Obok działa router I2P. Podąża za wydaniami Bitcoin Knots SHA256 (serii poprawek Bitcoin Knots utrzymywanej na bazie Bitcoin Core dla łańcucha SHA256) równolegle z pakietem Bitcoin Knots SHA256 zastępującym usługę bitcoind.',
  fr_FR:
    'Bitcoin Knots pour la chaîne SHA256, la chaîne que suit Bitcoin Core, comme second nœud à côté de votre service Bitcoin ou Bitcoin Knots existant. Il a son propre identifiant, ses propres ports et ses propres données, et il est élagué par défaut pour que les deux nœuds tiennent sur une seule machine. Utilisez-le si vous voulez un nœud avec les valeurs de politique par défaut de Knots sans remplacer le nœud dont dépendent vos autres services, ou associez-le à Datum Gateway (SHA256) Companion pour miner cette chaîne. Les nœuds élagués servent toujours leurs dépendants : un proxy RPC devant le nœud récupère auprès des pairs, à la demande, tout bloc élagué. Un routeur I2P tourne à côté. Il suit les versions de Bitcoin Knots SHA256 (la série de correctifs de Bitcoin Knots maintenue sur Bitcoin Core pour la chaîne SHA256) au même rythme que le paquet Bitcoin Knots SHA256 qui remplace le service bitcoind.',
}

export const torDescription = {
  en_US:
    'Required for .onion peer connectivity, onlynet=onion, or when a Tor address is requested.',
  es_ES:
    'Requerido para conectividad de pares .onion, onlynet=onion, o cuando se solicita una dirección Tor.',
  de_DE:
    'Erforderlich für .onion Peer-Konnektivität, onlynet=onion oder wenn eine Tor-Adresse angefordert wird.',
  pl_PL:
    'Wymagany dla połączeń .onion z peerami, onlynet=onion lub gdy żądany jest adres Tor.',
  fr_FR:
    "Requis pour la connectivité .onion entre pairs, onlynet=onion, ou lorsqu'une adresse Tor est demandée.",
}
