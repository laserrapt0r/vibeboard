'use strict';
// Cisco-Netzwerksymbole. „# Kennung“ beginnt eine Untergruppe. Je Zeile: Datei[=Kennung] | Deutsch | Englisch | weitere Suchwörter.
// Die Kennung weicht nur ab, wo der Dateiname der Quelle einen Tippfehler hat. Eine Datei ohne Zeile bricht den Bau ab.
const LIST = `
# routers
router | Router | Router | gateway
10700 | Router 10700 | 10700 router | serie
7500ars-7513 | Router 7500 (7513) | 7500 ARS (7513) router | serie
asr-1000-series | ASR 1000 | ASR 1000 series | router serie qfp
atm-router | ATM-Router | ATM router |
atm-tag-switch-router | ATM Tag Switch Router | ATM tag switch router | mpls
gigabit-switch-atm-tag-router | Gigabit-Switch-ATM-Tag-Router | Gigabit switch ATM tag router | mpls
broadband-router | Breitband-Router | Broadband router | dsl
carrier-routing-system | Carrier Routing System | Carrier routing system | crs router provider
content-service-router | Content-Service-Router | Content service router |
generic-gateway | Gateway allgemein | Generic gateway | netzübergang
iad-router | IAD-Router | IAD router | integrated access device
ip-telephony-router | IP-Telefonie-Router | IP telephony router | voip
iscsi-router | iSCSI-Router | iSCSI router | speicher san
itp | ITP | ITP | ip transfer point router
mgx-8000-multiservice-switch | MGX 8000 Multiservice-Switch | MGX 8000 multiservice switch | router
3200-mobile-access-router | Mobile Access Router 3200 | 3200 mobile access router | mobil
mobile-access-router | Mobile Access Router | Mobile access router | mobil wlan
nce-router | Router mit NCE | NCE router | network capability engine
netflow-router | NetFlow-Router | NetFlow router | analyse
optical-services-router | Optical-Services-Router | Optical services router | glasfaser
router-firewall | Router mit Firewall | Router with firewall | sicherheit
router-with-silicon-switch | Router mit Silicon Switch | Router with silicon switch | si
routerin-building=router-in-building | Router im Gebäude | Router in building | standort
service-router | Service-Router | Service router |
storage-router | Storage-Router | Storage router | speicher san
tdm-router | TDM-Router | TDM router |
voice-router | Voice-Router | Voice router | sprache telefonie
wavelength-router | Wavelength-Router | Wavelength router | glasfaser optik
wireless-router | WLAN-Router | Wireless router | funk wifi
cisco-unityexpress | Unity Express | Unity Express | router voicemail
axp | AXP | AXP | application extension platform router
cube | CUBE | CUBE | unified border element sbc
lan-to-lan | LAN zu LAN | LAN to LAN | kopplung
netsonar | NetSonar | NetSonar | scanner
programmable-switch | Programmierbarer Switch | Programmable switch |
cisco-1000 | Serie 1000 | 1000 series | router
# switches
workgroup-switch | Workgroup-Switch | Workgroup switch | layer 2 zugang access
layer-2-remote-switch | Layer-2-Remote-Switch | Layer 2 remote switch | l2
layer-3-switch | Layer-3-Switch | Layer 3 switch | l3 core multilayer
multilayer-remote-switch | Multilayer-Remote-Switch | Multilayer remote switch | l3
simulitlayer-switch=si-multilayer-switch | Multilayer-Switch mit Silicon | Si multilayer switch | l3 core
virtual-layer-switch | Virtual-Layer-Switch | Virtual layer switch | vss
vss | VSS | VSS | virtual switching system
route-switch-processor | Route-Switch-Prozessor | Route switch processor | rsp
intelliswitch-stack | Switch-Stapel | IntelliSwitch stack | stack
mulitswitch-device=multiswitch-device | Multiswitch-Gerät | Multiswitch device |
workgroup-director | Workgroup Director | Workgroup director |
nexus-1000 | Nexus 1000 | Nexus 1000 | switch virtuell rechenzentrum
nexus-2000 | Nexus 2000 | Nexus 2000 | switch fabric extender fex rechenzentrum
nexus-5000 | Nexus 5000 | Nexus 5000 | switch rechenzentrum
nexus-7000 | Nexus 7000 | Nexus 7000 | switch rechenzentrum
6700-series | Serie 6700 | 6700 series | switch
me-1100 | ME 1100 | ME 1100 | metro ethernet
atm-switch | ATM-Switch | ATM switch |
atm-fast-gigabit-etherswitch | ATM-/Gigabit-EtherSwitch | ATM fast gigabit EtherSwitch |
isdn-switch | ISDN-Switch | ISDN switch |
server-switch | Server-Switch | Server switch |
multi-fabric-server-switch | Multi-Fabric-Server-Switch | Multi-fabric server switch | infiniband
10ge-fcoe | 10GE/FCoE | 10GE/FCoE | switch fibre channel ethernet
100baset-hub | 100BaseT-Hub | 100BaseT hub | verteiler
hub | Hub | Hub | verteiler
small-hub | Kleiner Hub | Small hub | verteiler
cisco-hub | Hub mit Router | Hub with router | verteiler
bridge | Bridge | Bridge | brücke
repeater | Repeater | Repeater | verstärker
mau | MAU | MAU | media access unit token ring
cddi-fddi | CDDI/FDDI | CDDI/FDDI | konzentrator
transpath | TransPath | TransPath |
virtual-switch-controller-vsc3000 | Virtual Switch Controller VSC 3000 | Virtual switch controller VSC 3000 |
# security
firewall | Firewall | Firewall | brandmauer mauer
pix-firewall | PIX-Firewall | PIX firewall | brandmauer
centri-firewall | Centri-Firewall | Centri firewall | brandmauer
ios-firewall | IOS-Firewall | IOS firewall | brandmauer
firewall-service-module-fwsm | Firewall-Modul (FWSM) | Firewall service module (FWSM) | brandmauer
cisco-asa-5500 | ASA 5500 | ASA 5500 | firewall brandmauer adaptive security appliance
acs | ACS | ACS | access control server radius tacacs
nac-appliance | NAC-Appliance | NAC appliance | zugangskontrolle ise
cs-mars | CS-MARS | CS-MARS | monitoring analyse siem
csm-s | CSM-S | CSM-S | content switching ssl
detector | Detector | Detector | ddos erkennung anomalie
guard | Guard | Guard | ddos schutz
netranger | NetRanger | NetRanger | ids ips angriffserkennung
ciscosecurity | Sicherheitsverwaltung | Security management | richtlinie policy
cisco-ca | Zertifizierungsstelle (CA) | Certificate authority (CA) | zertifikat pki schlüssel
ssl-terminator | SSL-Terminator | SSL terminator | tls verschlüsselung
vpn-concentrator | VPN-Konzentrator | VPN concentrator | tunnel
vpn-gateway | VPN-Gateway | VPN gateway | tunnel
key | Schlüssel | Key | zugang
keys | Schlüsselbund | Keys | schlüssel zugang
lock | Schloss | Lock | gesperrt sicher
# wireless
accesspoint | Access Point | Access point | wlan funk wifi ap
dual-mode-ap | Dual-Mode-Access-Point | Dual mode AP | wlan funk wifi
lightweight-ap | Lightweight-Access-Point | Lightweight AP | wlan funk wifi lwapp capwap
mesh-ap | Mesh-Access-Point | Mesh AP | wlan funk wifi
wlan-controller | WLAN-Controller | WLAN controller | wlc funk wifi
wism | WiSM | WiSM | wlan controller modul
wireless-bridge | WLAN-Bridge | Wireless bridge | funkbrücke richtfunk
wireless-location-appliance | WLAN-Ortungsgerät | Wireless location appliance | standort
wireless-transport | Funkübertragung | Wireless transport | richtfunk
wireless | Funkgerät | Wireless | mobil
wi-fi-tag | Wi-Fi-Tag | Wi-Fi tag | ortung rfid
mse | MSE | MSE | mobility services engine
bbsm | BBSM | BBSM | building broadband
bbfw | Funkantenne | Fixed wireless antenna | richtfunk bbfw
bbfw-media | Funkwellen | Radio waves | funk signal bbfw
antenna | Antenne | Antenna | funk
radio-tower | Funkmast | Radio tower | sendemast mobilfunk
sattelite=satellite | Satellit | Satellite | funk weltraum
sattelite-dish=satellite-dish | Satellitenschüssel | Satellite dish | antenne
ground-terminal | Bodenstation | Ground terminal | satellit antenne
space-router | Weltraum-Router | Space router | satellit
rf-modem | Funkmodem | RF modem | radio
# voice
ip-phone | IP-Telefon | IP phone | voip
phone | Telefon | Phone | anruf
hootphone | Hootphone | Hootphone | telefon händler
cellular-phone | Mobiltelefon | Cellular phone | handy
mobile-access-ip-phone | Mobiles IP-Telefon | Mobile access IP phone | voip handy
softphone | Softphone | Softphone | telefon pc voip
ip-communicator | IP Communicator | IP Communicator | softphone headset
upc | Unified Personal Communicator | Unified Personal Communicator | softphone upc
pmc | PMC | PMC | personal communicator headset
ip | IP | IP | protokoll
fax | Fax | Fax | telefax
phone-fax | Telefon mit Fax | Phone/fax | telefax
callmanager | Unified CallManager | CallManager | cucm telefonanlage
cisco-unified-presence-server | Unified Presence Server | Unified Presence server | anwesenheit
unity-server | Unity-Server | Unity server | voicemail
meetingplace | MeetingPlace | MeetingPlace | konferenz
contact-center | Contact Center | Contact center | callcenter
icm | ICM | ICM | contact center routing
ics | ICS | ICS | integrated communications
communications-server | Kommunikationsserver | Communications server | telefonie
moh-server | Wartemusik-Server | MoH server | music on hold
mcu | MCU | MCU | konferenz videokonferenz
tp-mcu | TelePresence-MCU | TelePresence MCU | videokonferenz
h-323 | H.323 | H.323 | videokonferenz
gatekeeper | Gatekeeper | Gatekeeper | h323
universal-gateway | Universal-Gateway | Universal gateway | sprache
access-gateway | Access-Gateway | Access gateway | sprache
mas-gateway | MAS-Gateway | MAS gateway |
voice-switch | Voice-Switch | Voice switch | sprache telefonie
voice-atm-switch | Voice-ATM-Switch | Voice ATM switch | sprache telefonie
voice-commserver | Voice-Kommunikationsserver | Voice comm server | sprache telefonie
sip-proxy-werver=sip-proxy-server | SIP-Proxy-Server | SIP proxy server | voip
softswitch-pgw-mgc | Softswitch PGW/MGC | Softswitch PGW MGC | telefonie
generic-softswitch | Softswitch allgemein | Generic softswitch | telefonie
class-4-5-switch | Class-4/5-Switch | Class 4/5 switch | vermittlung telefonie
bts-10200 | BTS 10200 | BTS 10200 | softswitch
end-office | Ortsvermittlung | End office | telefonie
stp | STP | STP | signalisierung ss7
pbx | Telefonanlage (PBX) | PBX | nebenstellenanlage
pbx-switch | PBX-Switch | PBX switch | telefonanlage
octel | Voicemail-System | Voicemail system | octel
ata | ATA | ATA | analog telefon adapter
turret | Händlertelefon | Turret | börse
mxe | MXE | MXE | media experience engine
nce | NCE | NCE | network capability engine
# servers
file-server | Dateiserver mit Laufwerk | File server with drive | fileserver
fileserver | Dateiserver | File server | server fileserver
www-server | Webserver | WWW server | internet
directory-server | Verzeichnisserver | Directory server | ldap active directory
storage-server | Storage-Server | Storage server | speicher
server-with-router | Server mit Router | Server with router |
software-based-server | Softwarebasierter Server | Software based server | diskette
microwebserver | Micro-Webserver | Micro webserver |
standard-host | Host | Host | rechner server
host | X.25-Host | X.25 host | rechner
ibm-mainframe | Großrechner | Mainframe | ibm host
ibm-mini-as400 | Minirechner AS/400 | Mini AS/400 | ibm
ibm-tower | Tower-Server | Tower server | ibm
hp-mini | Minirechner | Minicomputer | hp
mini-vax | Minirechner VAX | Mini VAX | dec
supercomputer | Supercomputer | Supercomputer | großrechner hpc
front-end-processor | Front-End-Prozessor | Front end processor | fep mainframe
3174-desktop | 3174 Desktop | 3174 desktop | cluster controller
3x74-floor | 3x74 Standgerät | 3x74 floor | cluster controller
relational-database | Datenbank | Relational database | speicher sql
web-cluster | Web-Cluster | Web cluster | verbund
tape-array | Bandlaufwerke | Tape array | sicherung backup
jbod | JBOD | JBOD | festplatten
fc-storage | FC-Speicher | FC storage | fibre channel san
fibre-channel-disk-subsystem | Fibre-Channel-Plattensystem | Fibre channel disk subsystem | san speicher
fibre-channel-fabric-switch | Fibre-Channel-Fabric-Switch | Fibre channel fabric switch | san mds
director-class-fibre-channel-director | Fibre-Channel-Director | Director-class fibre channel director | san mds
vault | Vault | Vault | speicher tresor
diskette | Diskette | Diskette | speichern
rpsrps=rps | Redundantes Netzteil (RPS) | Redundant power supply (RPS) | strom
ups | USV | UPS | strom unterbrechungsfrei batterie
# content
ace | ACE | ACE | load balancer lastverteiler application control engine
content-switch | Content-Switch | Content switch | load balancer lastverteiler
content-switch-module | Content-Switch-Modul | Content switch module | load balancer csm
content-service-switch-1100 | Content Service Switch 1100 | Content service switch 1100 | load balancer css
localdirector | LocalDirector | LocalDirector | load balancer lastverteiler
distributed-director | DistributedDirector | DistributedDirector | load balancer global
ios-slb | IOS SLB | IOS SLB | server load balancing lastverteiler
content-engine-cache-director | Content Engine (Cache Director) | Content engine (cache director) | cache
content-transformation-engine-cte | Content Transformation Engine | Content transformation engine (CTE) |
cdm | CDM | CDM | content distribution manager
wae | WAE | WAE | wan beschleunigung waas
avs | AVS | AVS | application velocity system
cisco-file-engine | File Engine | File engine | dateien wafs
service-control | Service Control | Service control | sce
service-module | Service-Modul | Service module |
services | Dienste | Services | service
mediator | Mediator | Mediator | gebäude energie
iptv-server | IPTV-Server | IPTV server | video fernsehen
iptv-content-manager | IPTV-Content-Manager | IPTV content manager | video fernsehen
iptc | IPTC | IPTC |
streamer | Streamer | Streamer | video
umg-series | UMG-Serie | UMG series | media gateway
vsd | VSD | VSD |
ciscoworks | CiscoWorks | CiscoWorks | netzwerkverwaltung management
network-management | Netzwerkverwaltung | Network management | lupe monitoring
vip | VIP | VIP | versatile interface processor
pxf | PXF | PXF | prozessor
asic-processor | ASIC-Prozessor | ASIC processor | chip
generic-processor | Prozessor allgemein | Generic processor | chip
general-applicance=general-appliance | Appliance allgemein | General appliance | gerät
# transport
optical-transport | Optischer Transport | Optical transport | glasfaser dwdm
optical-amplifier | Optischer Verstärker | Optical amplifier | glasfaser
dwdm-filter | DWDM-Filter | DWDM filter | glasfaser
15200 | ONS 15200 | ONS 15200 | glasfaser dwdm
ons15500 | ONS 15500 | ONS 15500 | glasfaser dwdm
metro-1500 | Metro 1500 | Metro 1500 | glasfaser dwdm
adm | ADM | ADM | add drop multiplexer sdh
dpt | DPT | DPT | ring sdh
fddi-ring | FDDI-Ring | FDDI ring | glasfaser
token | Token Ring | Token ring | netz
mux | Multiplexer | Multiplexer | mux
ratemux | RateMUX | RateMUX | multiplexer
atm-3800 | ATM 3800 | ATM 3800 | multiplexer
dslam | DSLAM | DSLAM | dsl provider
ip-dsl | IP-DSL-Switch | IP DSL switch | dslam
longreach-cpe | Long-Reach-CPE | Long-reach CPE | dsl ethernet
mdu | MDU | MDU | mehrfamilienhaus gebäude
modem | Modem | Modem |
cable-modem | Kabelmodem | Cable modem | docsis
ubr910 | uBR910 | uBR910 | kabelmodem
csu-dsu | CSU/DSU | CSU/DSU | standleitung
pad | PAD | PAD | x25
pad-x-28 | PAD X.28 | PAD X.28 | x25
protocol-translator | Protokollumsetzer | Protocol translator | übersetzer
breakout-box | Breakout-Box | Breakout box | verteiler
cloud | Netzwerkwolke | Network cloud | internet wan cloud
dot-dot | Punkte | Dots | fortsetzung weitere
# endpoints
pc | PC | PC | rechner arbeitsplatz client
laptop | Laptop | Laptop | notebook client
workstation | Workstation | Workstation | arbeitsplatz rechner
sun-workstation | Workstation Unix | Unix workstation | sun rechner
macintosh | Macintosh | Macintosh | mac rechner
terminal | Terminal | Terminal | bildschirm
web-browser | Webbrowser | Web browser | internet pc
pc-software | PC mit Software | PC software | diskette
pc-adapter-card | PC-Adapterkarte | PC adapter card | netzwerkkarte
pc-routercard | PC mit Routerkarte | PC router card |
pc-video | PC-Video | PC video | webcam kamera
ssc | SSC | SSC | laptop client
tablet | Tablet | Tablet |
pda | PDA | PDA | handheld
handheld | Handheld | Handheld | gerät
scanner | Scanner | Scanner | lager barcode
printer | Drucker | Printer | drucken
video-camera | Videokamera | Video camera | kamera
microphone | Mikrofon | Microphone | audio
speaker | Lautsprecher | Speaker | audio
tv | Fernseher | TV | video
set-top-box | Set-Top-Box | Set-top box | fernsehen
stb | Set-Top-Box klein | STB | fernsehen
file-cabinet | Aktenschrank | File cabinet | ablage
page-icon=page | Seite | Page | dokument
# places
branch-office | Zweigstelle | Branch office | filiale gebäude niederlassung
generic-building | Gebäude | Generic building | hochhaus zentrale büro
government-building | Regierungsgebäude | Government building | behörde
small-business | Kleinbetrieb | Small business | laden geschäft
university | Universität | University | schule hochschule
telecommuter-house | Homeoffice mit Router | Telecommuter house with router | haus zuhause
telecommuter-house-pc | Homeoffice mit PC | Telecommuter house with PC | haus zuhause
telecommuter-icon=telecommuter | Pendelnde Person | Telecommuter | laufen unterwegs
androgenous-person=person-at-desk | Person am Schreibtisch | Person at desk | arbeitsplatz benutzer
mac-woman | Frau am Rechner | Woman at computer | benutzer person
pc-man | Mann am Rechner | Man at computer | benutzer person
man-woman | Mann und Frau | Man and woman | benutzer personen
standing-man | Stehender Mann | Standing man | benutzer person
standing-woman | Stehende Frau | Standing woman | benutzer person
sitting-woman | Sitzende Frau mit Laptop | Sitting woman | benutzer person
running-man | Laufender Mann | Running man | person unterwegs
car-1=car | Auto | Car | fahrzeug
truck | Lkw | Truck | fahrzeug lieferung
`;
// Nicht übernommen: defekte Datei, eingebettetes Pixelbild, eingedruckte Notizen oder Größenangaben, abgeschnitten, doppelt
const SKIP = new Set(['shortcut-to-asa-ps', 'safeharbor-icon', 'svx', 'internet-streamer', 'mobile-streamer', 'system-controller', 'car']);

const SYMBOLS = {};
let group = '';
for (const line of LIST.trim().split('\n')) {
  if (line.startsWith('# ')) {
    group = line.slice(2);
    continue;
  }
  const [key, de, en, words = ''] = line.split('|').map((s) => s.trim());
  const [file, id = file] = key.split('=');
  if (SYMBOLS[file]) throw new Error(`Cisco: doppelt: ${file}`);
  SYMBOLS[file] = { id, group, de, en, words };
}
module.exports = { SYMBOLS, SKIP };
