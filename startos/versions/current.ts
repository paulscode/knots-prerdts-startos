import { IMPOSSIBLE, T, VersionInfo } from '@start9labs/start-sdk'
import { readFile, writeFile } from 'fs/promises'
import { clearOnionTarget } from 'tor-startos/startos/utils/target'
import { bitcoinConfFile } from '../fileModels/bitcoin.conf'
import { restoreLegacyNoLimit } from '../fileModels/bitcoinConfCodec'
import { onionBinding } from '../init/onionTarget'
import { sdk } from '../sdk'
import { rootDir } from '../utils'
import { moveLegacyWallets } from '../walletLayout'
import { raiseDatacarriercost32 } from './v32.1_0'

/** Knots 29.3's built-in software expiry, which the pre-RDTS Other Settings form wrote on every save. */
const knots293SoftwareExpiry = 1825593420

async function dropInheritedSoftwareExpiry(effects: T.Effects) {
  const conf = await bitcoinConfFile.read().once()
  if (conf?.softwareexpiry === knots293SoftwareExpiry) {
    await bitcoinConfFile.merge(effects, { softwareexpiry: undefined })
  }
}

/** Every mempool policy key, unset so the arriving flavor's own defaults apply. */
const mempoolReset = {
  persistmempool: undefined,
  maxmempool: undefined,
  mempoolexpiry: undefined,
  mempoolfullrbf: undefined,
  permitbaremultisig: undefined,
  datacarrier: undefined,
  datacarriersize: undefined,
  permitbaredatacarrier: undefined,
  rejectparasites: undefined,
  rejecttokens: undefined,
  mempoolreplacement: undefined,
  mempooltruc: undefined,
  permitbareanchor: undefined,
  permitephemeral: undefined,
  minrelaytxfee: undefined,
  bytespersigop: undefined,
  bytespersigopstrict: undefined,
  maxtxlegacysigops: undefined,
  limitancestorcount: undefined,
  limitancestorsize: undefined,
  limitdescendantcount: undefined,
  limitdescendantsize: undefined,
  permitbarepubkey: undefined,
  maxscriptsize: undefined,
  datacarriercost: undefined,
  acceptnonstddatacarrier: undefined,
  dustrelayfee: undefined,
  acceptunknownwitness: undefined,
  minrelaycoinblocks: undefined,
  minrelaymaturity: undefined,
}

// Keys Core does not model and would carry over verbatim; this flavor's writer always emits deprecatedrpc.
const knotsOnlyKey =
  /^(deprecatedrpc=create_bdb|blockmaxsize=|blockreconstructionextratxnsize=)/

// Data written before #knotssha:32.1:8, and by older flavors, can still have wallets at the datadir root.
const moveWallets = () => moveLegacyWallets(sdk.volumes.main.path, rootDir)

const toCore = async ({ effects }: { effects: T.Effects }) => {
  await bitcoinConfFile.merge(effects, mempoolReset)
  const path = '/media/startos/volumes/main/bitcoin.conf'
  const conf = await readFile(path, 'utf8')
  await writeFile(
    path,
    restoreLegacyNoLimit(
      conf
        .split('\n')
        .filter((line) => !knotsOnlyKey.test(line))
        .join('\n'),
    ),
  )
  await clearOnionTarget(sdk, effects, onionBinding)
}

const fromCore = {
  up: async ({ effects }: { effects: T.Effects }) => {
    await moveWallets()
    await bitcoinConfFile.merge(effects, mempoolReset)
    await dropInheritedSoftwareExpiry(effects)
    await raiseDatacarriercost32(effects)
  },
}

const fromKnots = {
  up: async ({ effects }: { effects: T.Effects }) => {
    await moveWallets()
    await dropInheritedSoftwareExpiry(effects)
    await raiseDatacarriercost32(effects)
  },
}

export const current = VersionInfo.of({
  version: '#knotssha:32.1:8',
  releaseNotes: {
    en_US: `Bitcoin Knots SHA256 32.1: Bitcoin Knots' relay and mining policy controls, with Knots' defaults, on Bitcoin Core 32.1. It follows the same chain as Bitcoin Core.

- ZeroMQ notifications are now reachable only by other services on this server, no longer from your local network. The ZeroMQ Block and ZeroMQ Transaction interfaces are removed; services that use ZeroMQ, such as LND, are unaffected.
- Peers that connect through your .onion address learn only that address, never your public IP address, and a misbehaving one is disconnected without affecting your other onion peers. Requires Tor 0.4.9.17:4 or later.
- On disks under roughly 900 GB, the Pruning setting can no longer be left empty.
- Send Coins and Send All Coins warn before spending and check the amount and fee rate before they send.
- Peer Settings offers Private Broadcast, which sends each transaction submitted over RPC through its own short-lived Tor or I2P connection.
- Switching here from Bitcoin Core keeps your synced chain and resets the mempool settings to this node's defaults. Switching from this node to Bitcoin Core 31 or older, or to Bitcoin Knots (pre-RDTS), is refused: they run an older major version.
- New spam filters, on by default: output hashes and keys that are all printable text, witness items a script drops without using them, and multisig keys that no signature proves now count as data. Payments to future witness versions are no longer relayed (Accept Unknown Witness is off by default).
- Download UTXO Snapshot accepts https links only and needs 11 GiB of free space. It is not offered on a pruned node with the Block Filter Index or Coinstats Index on: in that combination Bitcoin Core 32.1, and so this node, stops when the snapshot finishes validating (https://github.com/bitcoin/bitcoin/issues/36939). Turn the index off first, or sync without a snapshot.
- Bitcoin accepts up to 64 RPC connections at once by default, so services such as Electrs can run alongside it without stalling its health checks or other services that use it. Adjust the limit under Max RPC Connections in RPC Settings. Connections from onion peers close when Bitcoin stops.
- If Stop does not finish within 10 minutes before you update, restart the server and update once it is back up.
- Bitcoin advertises a clearnet address to other nodes only when one is published on the Peer interface.
- Bitcoin Knots SHA256 32.1.knots-sha256.20261130 brings in Bitcoin Knots 29.5.1's policy and fixes. Under the default policy, a public key in a spent witness script now counts as data unless a signature verifies against it.
- Stopping Bitcoin no longer waits for a health check to finish.
- An empty Connect list in Peer Settings turns off automatic outbound connections.
- The built-in I2P router now uses i2pd 3.0.
- When a number setting appears more than once in bitcoin.conf, the configuration actions now show and keep the value Bitcoin uses.
- Wallets using the default location move into the wallets folder, so backups keep wallets named after blockchain data folders.
- Backups no longer include the temporary chainstate and download of Download UTXO Snapshot.
- After a restore, Download UTXO Snapshot is offered again until the node has synced.

[Full release notes](https://github.com/paulscode/knots-sha256/releases/tag/v32.1.knots-sha256.20261130)`,
    es_ES: `Bitcoin Knots SHA256 32.1: los controles de política de retransmisión y minería de Bitcoin Knots, con los valores predeterminados de Knots, sobre Bitcoin Core 32.1. Sigue la misma cadena que Bitcoin Core.

- Las notificaciones ZeroMQ ahora solo son accesibles para otros servicios de este servidor, ya no desde su red local. Se eliminan las interfaces Bloque ZeroMQ y Transacción ZeroMQ; los servicios que usan ZeroMQ, como LND, no se ven afectados.
- Los pares que se conectan a través de su dirección .onion solo conocen esa dirección, nunca su dirección IP pública, y uno que se comporte mal se desconecta sin afectar a sus demás pares onion. Requiere Tor 0.4.9.17:4 o posterior.
- En discos de menos de unos 900 GB, el ajuste Poda ya no puede quedar vacío.
- Enviar monedas y Enviar todas las monedas avisan antes de gastar y comprueban el importe y la tasa de comisión antes de enviar.
- Configuración de pares ofrece Transmisión privada, que envía cada transacción recibida por RPC a través de su propia conexión Tor o I2P de corta duración.
- Cambiar a este nodo desde Bitcoin Core conserva su cadena sincronizada y restablece la configuración de la mempool a los valores predeterminados de este nodo. Se rechaza el cambio de este nodo a Bitcoin Core 31 o anterior, o a Bitcoin Knots (pre-RDTS): ejecutan una versión mayor más antigua.
- Nuevos filtros de spam, activados por defecto: los hashes y claves de salida compuestos solo por texto imprimible, los elementos de testigo que un script descarta sin usarlos y las claves multifirma que ninguna firma demuestra ahora cuentan como datos. Los pagos a versiones de testigo futuras ya no se retransmiten (Accept Unknown Witness está desactivado por defecto).
- Descargar instantánea UTXO (assumeutxo) solo acepta enlaces https y necesita 11 GiB de espacio libre. No se ofrece en un nodo podado con el Índice de filtros de bloques o el Índice Coinstats activado: en esa combinación, Bitcoin Core 32.1, y por tanto este nodo, se detiene cuando la instantánea termina de validarse (https://github.com/bitcoin/bitcoin/issues/36939). Desactive primero el índice o sincronice sin instantánea.
- Bitcoin acepta por defecto hasta 64 conexiones RPC a la vez, de modo que servicios como Electrs pueden funcionar junto a él sin bloquear sus comprobaciones de estado ni otros servicios que lo usan. Ajuste el límite en Máximo de conexiones RPC, dentro de la configuración RPC. Las conexiones de pares onion se cierran cuando Bitcoin se detiene.
- Si Detener no termina en 10 minutos antes de actualizar, reinicie el servidor y actualice cuando vuelva a estar en marcha.
- Bitcoin anuncia una dirección clearnet a otros nodos solo cuando hay una publicada en la interfaz Peer.
- Bitcoin Knots SHA256 32.1.knots-sha256.20261130 incorpora la política y las correcciones de Bitcoin Knots 29.5.1. Con la política predeterminada, una clave pública en un script de testigo gastado ahora cuenta como datos salvo que se verifique correctamente una firma con esa clave.
- Al detener Bitcoin ya no se espera a que termine una comprobación de estado en curso.
- Una lista vacía en el modo Conectar de los ajustes de pares desactiva las conexiones salientes automáticas.
- El enrutador I2P integrado ahora usa i2pd 3.0.
- Cuando un ajuste numérico aparece más de una vez en bitcoin.conf, las acciones de configuración ahora muestran y conservan el valor que usa Bitcoin.
- Los monederos de la ubicación predeterminada se trasladan a la carpeta wallets, para que las copias de seguridad incluyan los que tienen el mismo nombre que una carpeta de datos de la cadena.
- Las copias de seguridad ya no incluyen el chainstate temporal ni la descarga de Descargar instantánea UTXO.
- Tras una restauración, Descargar instantánea UTXO vuelve a ofrecerse hasta que el nodo se haya sincronizado.

[Notas completas de la versión](https://github.com/paulscode/knots-sha256/releases/tag/v32.1.knots-sha256.20261130)`,
    de_DE: `Bitcoin Knots SHA256 32.1: die Richtlinien für Weiterleitung und Mining von Bitcoin Knots, mit den Standardwerten von Knots, auf Bitcoin Core 32.1. Es folgt derselben Chain wie Bitcoin Core.

- ZeroMQ-Benachrichtigungen sind jetzt nur noch für andere Dienste auf diesem Server erreichbar, nicht mehr aus Ihrem lokalen Netzwerk. Die Schnittstellen ZeroMQ-Block und ZeroMQ-Transaktion wurden entfernt; Dienste, die ZeroMQ nutzen, etwa LND, sind nicht betroffen.
- Peers, die sich über Ihre .onion-Adresse verbinden, erfahren nur diese Adresse, nie Ihre öffentliche IP-Adresse, und ein Peer, der sich fehlverhält, wird getrennt, ohne Ihre anderen Onion-Peers zu beeinträchtigen. Erfordert Tor 0.4.9.17:4 oder neuer.
- Auf Datenträgern unter etwa 900 GB darf die Einstellung Beschneidung nicht mehr leer bleiben.
- Coins senden und Alle Coins senden warnen vor dem Ausgeben und prüfen Betrag und Gebührensatz, bevor sie senden.
- Die Peer-Einstellungen bieten Privater Broadcast, der jede per RPC übermittelte Transaktion über eine eigene kurzlebige Tor- oder I2P-Verbindung sendet.
- Ein Wechsel von Bitcoin Core zu diesem Knoten behält Ihre synchronisierte Chain und setzt die Mempool-Einstellungen auf die Standardwerte dieses Knotens zurück. Ein Wechsel von diesem Knoten zu Bitcoin Core 31 oder älter oder zu Bitcoin Knots (pre-RDTS) wird abgelehnt: Sie laufen auf einer älteren Hauptversion.
- Neue Spamfilter, standardmäßig aktiv: Ausgabe-Hashes und -Schlüssel, die nur aus druckbarem Text bestehen, Witness-Elemente, die ein Skript ungenutzt verwirft, und Multisig-Schlüssel, die durch keine Signatur belegt sind, zählen jetzt als Daten. Zahlungen an zukünftige Witness-Versionen werden nicht mehr weitergeleitet (Accept Unknown Witness ist standardmäßig aus).
- UTXO-Snapshot herunterladen (assumeutxo) akzeptiert nur https-Links und benötigt 11 GiB freien Speicherplatz. Es wird auf einem gekürzten (pruned) Knoten mit aktiviertem Blockfilter-Index oder Coinstats-Index nicht angeboten: In dieser Kombination hält Bitcoin Core 32.1, und damit dieser Knoten, an, sobald die Validierung des Snapshots abgeschlossen ist (https://github.com/bitcoin/bitcoin/issues/36939). Schalten Sie zuerst den Index aus oder synchronisieren Sie ohne Snapshot.
- Bitcoin akzeptiert standardmäßig bis zu 64 RPC-Verbindungen gleichzeitig, sodass Dienste wie Electrs neben ihm laufen können, ohne seine Zustandsprüfungen oder andere Dienste, die es nutzen, aufzuhalten. Das Limit lässt sich unter Maximale RPC-Verbindungen in den RPC-Einstellungen anpassen. Verbindungen von Onion-Peers werden geschlossen, wenn Bitcoin stoppt.
- Wenn Stoppen vor dem Update nicht innerhalb von 10 Minuten abgeschlossen ist, starten Sie den Server neu und aktualisieren Sie, sobald er wieder läuft.
- Bitcoin gibt anderen Knoten nur dann eine Clearnet-Adresse bekannt, wenn auf der Peer-Schnittstelle eine veröffentlicht ist.
- Bitcoin Knots SHA256 32.1.knots-sha256.20261130 übernimmt die Richtlinien und Korrekturen von Bitcoin Knots 29.5.1. Nach der Standardrichtlinie zählt ein öffentlicher Schlüssel in einem ausgegebenen Witness-Skript jetzt als Daten, sofern nicht eine Signatur mit diesem Schlüssel erfolgreich geprüft wird.
- Beim Stoppen wartet Bitcoin nicht mehr auf den Abschluss einer laufenden Zustandsprüfung.
- Eine leere Liste im Modus Verbinden deaktiviert automatische ausgehende Verbindungen.
- Der integrierte I2P-Router verwendet jetzt i2pd 3.0.
- Wenn eine numerische Einstellung mehrfach in bitcoin.conf steht, zeigen und behalten die Konfigurationsaktionen jetzt den Wert, den Bitcoin verwendet.
- Wallets am Standardpfad werden in den Ordner wallets verschoben, sodass Backups auch Wallets mit dem Namen eines Blockchain-Datenordners enthalten.
- Backups enthalten den temporären Chainstate und den Download von „UTXO-Snapshot herunterladen“ nicht mehr.
- Nach einer Wiederherstellung wird „UTXO-Snapshot herunterladen“ wieder angeboten, bis der Knoten synchronisiert ist.

[Vollständige Versionshinweise](https://github.com/paulscode/knots-sha256/releases/tag/v32.1.knots-sha256.20261130)`,
    pl_PL: `Bitcoin Knots SHA256 32.1: ustawienia zasad przekazywania i kopania z Bitcoin Knots, z domyślnymi wartościami Knots, na Bitcoin Core 32.1. Podąża za tym samym łańcuchem co Bitcoin Core.

- Powiadomienia ZeroMQ są teraz dostępne tylko dla innych usług na tym serwerze, a nie z sieci lokalnej. Usunięto interfejsy Blok ZeroMQ i Transakcja ZeroMQ; usługi korzystające z ZeroMQ, takie jak LND, działają bez zmian.
- Węzły łączące się przez Twój adres .onion poznają tylko ten adres, nigdy Twojego publicznego adresu IP, a węzeł, który źle się zachowuje, zostaje rozłączony bez wpływu na pozostałe węzły onion. Wymaga Tor 0.4.9.17:4 lub nowszego.
- Na dyskach mniejszych niż około 900 GB ustawienie Przycinanie nie może już pozostać puste.
- Wyślij monety i Wyślij wszystkie monety ostrzegają przed wydaniem środków i sprawdzają kwotę oraz stawkę opłaty przed wysłaniem.
- Ustawienia peerów oferują Prywatne rozgłaszanie, które wysyła każdą transakcję przekazaną przez RPC własnym, krótkotrwałym połączeniem Tor lub I2P.
- Przełączenie na ten węzeł z Bitcoin Core zachowuje zsynchronizowany łańcuch i przywraca ustawienia mempoola do wartości domyślnych tego węzła. Przełączenie z tego węzła na Bitcoin Core 31 lub starszy albo na Bitcoin Knots (pre-RDTS) jest odrzucane: działają one na starszej wersji głównej.
- Nowe filtry spamu, domyślnie włączone: skróty i klucze wyjść składające się wyłącznie z drukowalnego tekstu, elementy świadka, które skrypt odrzuca bez użycia, oraz klucze multisig, których nie potwierdza żaden podpis, są teraz liczone jako dane. Płatności do przyszłych wersji świadka nie są już przekazywane dalej (Accept Unknown Witness jest domyślnie wyłączone).
- Pobierz migawkę UTXO (assumeutxo) przyjmuje tylko linki https i wymaga 11 GiB wolnego miejsca. Nie jest dostępna na przyciętym węźle z włączonym Indeksem filtrów bloków lub Indeksem Coinstats: w takim połączeniu Bitcoin Core 32.1, a więc i ten węzeł, zatrzymuje się po zakończeniu walidacji migawki (https://github.com/bitcoin/bitcoin/issues/36939). Najpierw wyłącz indeks lub synchronizuj bez migawki.
- Bitcoin domyślnie przyjmuje do 64 połączeń RPC jednocześnie, dzięki czemu usługi takie jak Electrs mogą działać obok niego bez blokowania jego kontroli stanu ani innych usług, które z niego korzystają. Limit można zmienić w polu Maksymalna liczba połączeń RPC w ustawieniach RPC. Połączenia od węzłów onion są zamykane, gdy Bitcoin się zatrzymuje.
- Jeśli Zatrzymaj nie zakończy się w ciągu 10 minut przed aktualizacją, uruchom ponownie serwer i zaktualizuj, gdy znów będzie działał.
- Bitcoin ogłasza innym węzłom adres clearnet tylko wtedy, gdy jest on opublikowany w interfejsie Peer.
- Bitcoin Knots SHA256 32.1.knots-sha256.20261130 wprowadza zasady i poprawki z Bitcoin Knots 29.5.1. Przy domyślnych zasadach klucz publiczny w wydanym skrypcie witness jest teraz liczony jako dane, chyba że podpis zostanie poprawnie zweryfikowany za pomocą tego klucza.
- Zatrzymanie Bitcoina nie czeka już na zakończenie trwającej kontroli stanu.
- Pusta lista w trybie Połącz wyłącza automatyczne połączenia wychodzące.
- Wbudowany router I2P korzysta teraz z i2pd 3.0.
- Gdy ustawienie liczbowe występuje w bitcoin.conf więcej niż raz, akcje konfiguracji pokazują i zachowują teraz wartość, której używa Bitcoin.
- Portfele w domyślnej lokalizacji są przenoszone do folderu wallets, dzięki czemu kopie zapasowe obejmują też portfele o nazwach katalogów danych łańcucha bloków.
- Kopie zapasowe nie zawierają już tymczasowego chainstate ani pobranego pliku akcji Pobierz migawkę UTXO.
- Po przywróceniu akcja Pobierz migawkę UTXO jest ponownie dostępna, dopóki węzeł się nie zsynchronizuje.

[Pełne informacje o wydaniu](https://github.com/paulscode/knots-sha256/releases/tag/v32.1.knots-sha256.20261130)`,
    fr_FR: `Bitcoin Knots SHA256 32.1 : les réglages de politique de relais et de minage de Bitcoin Knots, avec les valeurs par défaut de Knots, sur Bitcoin Core 32.1. Il suit la même chaîne que Bitcoin Core.

- Les notifications ZeroMQ ne sont désormais accessibles qu’aux autres services de ce serveur, et non plus depuis votre réseau local. Les interfaces Bloc ZeroMQ et Transaction ZeroMQ sont supprimées ; les services qui utilisent ZeroMQ, comme LND, ne sont pas affectés.
- Les pairs qui se connectent via votre adresse .onion ne connaissent que cette adresse, jamais votre adresse IP publique, et un pair au comportement abusif est déconnecté sans affecter vos autres pairs onion. Nécessite Tor 0.4.9.17:4 ou une version ultérieure.
- Sur les disques de moins de 900 Go environ, le réglage Élagage ne peut plus rester vide.
- Envoyer des pièces et Envoyer toutes les pièces avertissent avant de dépenser et vérifient le montant et le taux de frais avant d’envoyer.
- Paramètres des pairs propose Diffusion privée, qui envoie chaque transaction soumise par RPC via sa propre connexion Tor ou I2P de courte durée.
- Passer à ce nœud depuis Bitcoin Core conserve votre chaîne synchronisée et rétablit les paramètres du mempool aux valeurs par défaut de ce nœud. Le passage de ce nœud à Bitcoin Core 31 ou antérieur, ou à Bitcoin Knots (pre-RDTS), est refusé : ils exécutent une version majeure plus ancienne.
- Nouveaux filtres anti-spam, activés par défaut : les hachages et clés de sortie composés uniquement de texte imprimable, les éléments de témoin qu'un script abandonne sans les utiliser et les clés multisig qu'aucune signature ne prouve comptent désormais comme des données. Les paiements vers de futures versions de témoin ne sont plus relayés (Accept Unknown Witness est désactivé par défaut).
- Télécharger l'instantané UTXO (assumeutxo) n'accepte que les liens https et nécessite 11 Gio d'espace libre. Il n'est pas proposé sur un nœud élagué dont l'Index des filtres de blocs ou l'Index Coinstats est activé : dans cette combinaison, Bitcoin Core 32.1, et donc ce nœud, s'arrête lorsque la validation de l'instantané se termine (https://github.com/bitcoin/bitcoin/issues/36939). Désactivez d'abord l'index, ou synchronisez sans instantané.
- Bitcoin accepte par défaut jusqu'à 64 connexions RPC simultanées, afin que des services comme Electrs puissent fonctionner à ses côtés sans bloquer ses contrôles d'état ni les autres services qui l'utilisent. Ajustez la limite dans Connexions RPC maximales, dans les paramètres RPC. Les connexions des pairs onion se ferment lorsque Bitcoin s'arrête.
- Si Arrêter ne se termine pas en 10 minutes avant la mise à jour, redémarrez le serveur et mettez à jour une fois qu’il est de nouveau en marche.
- Bitcoin n'annonce une adresse clearnet aux autres nœuds que lorsqu'une adresse est publiée sur l'interface Peer.
- Bitcoin Knots SHA256 32.1.knots-sha256.20261130 reprend la politique et les correctifs de Bitcoin Knots 29.5.1. Avec la politique par défaut, une clé publique dans un script de témoin dépensé est désormais comptée comme des données, sauf si une signature a été vérifiée avec cette clé.
- L'arrêt de Bitcoin n'attend plus la fin d'un contrôle d'état en cours.
- Une liste vide en mode Connecter désactive les connexions sortantes automatiques.
- Le routeur I2P intégré utilise désormais i2pd 3.0.
- Lorsqu’un réglage numérique apparaît plusieurs fois dans bitcoin.conf, les actions de configuration affichent et conservent désormais la valeur utilisée par Bitcoin.
- Les portefeuilles à l’emplacement par défaut sont déplacés dans le dossier wallets, de sorte que les sauvegardes incluent aussi ceux qui portent le nom d’un dossier de données de la blockchain.
- Les sauvegardes n’incluent plus le chainstate temporaire ni le téléchargement de Télécharger l’instantané UTXO.
- Après une restauration, Télécharger l’instantané UTXO est de nouveau proposé jusqu’à ce que le nœud soit synchronisé.

[Notes de version complètes](https://github.com/paulscode/knots-sha256/releases/tag/v32.1.knots-sha256.20261130)`,
  },
  migrations: {
    up: moveWallets,
    down: IMPOSSIBLE,
    // Arrival from another flavor. Leaving goes back to Bitcoin Core 32 only: older lines cannot take 32.x data.
    other: {
      '^32': {
        up: fromCore.up,
        down: toCore,
      },
      '^31': fromCore,
      '^30': fromCore,
      '^29': fromCore,
      '^28': fromCore,
      '^#knotsprerdts:29.3': fromKnots,
      // #knots after :7 is the RDTS chain.
      '<=#knots:29.3:7': fromKnots,
    },
  },
})
  // Bitcoin Core's 32.x version and its satisfies list; claim a revision only once every dependent-facing change up to it is here.
  .satisfies('32.1:7')
  .satisfies('32.1:6')
  .satisfies('32.1:5')
  .satisfies('31.2:5')
  .satisfies('30.4:4')
  .satisfies('29.5:4')
  .satisfies('28.4:42')
