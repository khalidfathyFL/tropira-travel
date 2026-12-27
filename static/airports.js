// Major airports for the From/To suggestions: "CODE|City|Airport|Country".
// Any 3-letter IATA code still works even if it's not listed here.
window.AIRPORTS = `
CAI|Cairo|Cairo International|Egypt
SPX|Giza|Sphinx International|Egypt
HBE|Alexandria|Borg El Arab|Egypt
HRG|Hurghada|Hurghada International|Egypt
SSH|Sharm El Sheikh|Sharm El Sheikh International|Egypt
LXR|Luxor|Luxor International|Egypt
ASW|Aswan|Aswan International|Egypt
RMF|Marsa Alam|Marsa Alam International|Egypt
DXB|Dubai|Dubai International|United Arab Emirates
DWC|Dubai|Al Maktoum International|United Arab Emirates
AUH|Abu Dhabi|Zayed International|United Arab Emirates
SHJ|Sharjah|Sharjah International|United Arab Emirates
RKT|Ras Al Khaimah|Ras Al Khaimah International|United Arab Emirates
DOH|Doha|Hamad International|Qatar
KWI|Kuwait City|Kuwait International|Kuwait
BAH|Manama|Bahrain International|Bahrain
MCT|Muscat|Muscat International|Oman
RUH|Riyadh|King Khalid International|Saudi Arabia
JED|Jeddah|King Abdulaziz International|Saudi Arabia
DMM|Dammam|King Fahd International|Saudi Arabia
MED|Medina|Prince Mohammad bin Abdulaziz|Saudi Arabia
AHB|Abha|Abha International|Saudi Arabia
TUU|Tabuk|Tabuk Regional|Saudi Arabia
AMM|Amman|Queen Alia International|Jordan
AQJ|Aqaba|King Hussein International|Jordan
BEY|Beirut|Rafic Hariri International|Lebanon
BGW|Baghdad|Baghdad International|Iraq
EBL|Erbil|Erbil International|Iraq
IKA|Tehran|Imam Khomeini International|Iran
TLV|Tel Aviv|Ben Gurion|Israel
IST|Istanbul|Istanbul Airport|Türkiye
SAW|Istanbul|Sabiha Gökçen|Türkiye
AYT|Antalya|Antalya Airport|Türkiye
ESB|Ankara|Esenboğa|Türkiye
CMN|Casablanca|Mohammed V International|Morocco
RAK|Marrakesh|Marrakesh Menara|Morocco
TUN|Tunis|Tunis-Carthage|Tunisia
ALG|Algiers|Houari Boumediene|Algeria
TIP|Tripoli|Mitiga International|Libya
KRT|Khartoum|Khartoum International|Sudan
ADD|Addis Ababa|Bole International|Ethiopia
NBO|Nairobi|Jomo Kenyatta International|Kenya
JNB|Johannesburg|O. R. Tambo International|South Africa
CPT|Cape Town|Cape Town International|South Africa
LOS|Lagos|Murtala Muhammed International|Nigeria
ACC|Accra|Kotoka International|Ghana
LHR|London|Heathrow|United Kingdom
LGW|London|Gatwick|United Kingdom
STN|London|Stansted|United Kingdom
MAN|Manchester|Manchester Airport|United Kingdom
EDI|Edinburgh|Edinburgh Airport|United Kingdom
DUB|Dublin|Dublin Airport|Ireland
CDG|Paris|Charles de Gaulle|France
ORY|Paris|Orly|France
NCE|Nice|Côte d'Azur|France
FRA|Frankfurt|Frankfurt Airport|Germany
MUC|Munich|Munich Airport|Germany
BER|Berlin|Berlin Brandenburg|Germany
DUS|Düsseldorf|Düsseldorf Airport|Germany
HAM|Hamburg|Hamburg Airport|Germany
AMS|Amsterdam|Schiphol|Netherlands
BRU|Brussels|Brussels Airport|Belgium
ZRH|Zurich|Zurich Airport|Switzerland
GVA|Geneva|Geneva Airport|Switzerland
VIE|Vienna|Vienna International|Austria
FCO|Rome|Fiumicino|Italy
MXP|Milan|Malpensa|Italy
VCE|Venice|Marco Polo|Italy
MAD|Madrid|Barajas|Spain
BCN|Barcelona|El Prat|Spain
AGP|Málaga|Málaga Airport|Spain
LIS|Lisbon|Humberto Delgado|Portugal
ATH|Athens|Athens International|Greece
CPH|Copenhagen|Kastrup|Denmark
ARN|Stockholm|Arlanda|Sweden
OSL|Oslo|Gardermoen|Norway
HEL|Helsinki|Helsinki Airport|Finland
WAW|Warsaw|Chopin|Poland
PRG|Prague|Václav Havel|Czechia
BUD|Budapest|Ferenc Liszt|Hungary
OTP|Bucharest|Henri Coandă|Romania
SVO|Moscow|Sheremetyevo|Russia
LCA|Larnaca|Larnaca International|Cyprus
MLA|Malta|Malta International|Malta
JFK|New York|John F. Kennedy International|United States
EWR|New York|Newark Liberty International|United States
LGA|New York|LaGuardia|United States
IAD|Washington|Dulles International|United States
BOS|Boston|Logan International|United States
ORD|Chicago|O'Hare International|United States
ATL|Atlanta|Hartsfield-Jackson|United States
MIA|Miami|Miami International|United States
MCO|Orlando|Orlando International|United States
DFW|Dallas|Dallas/Fort Worth International|United States
IAH|Houston|George Bush Intercontinental|United States
DEN|Denver|Denver International|United States
LAX|Los Angeles|Los Angeles International|United States
SFO|San Francisco|San Francisco International|United States
SEA|Seattle|Seattle-Tacoma International|United States
LAS|Las Vegas|Harry Reid International|United States
YYZ|Toronto|Pearson International|Canada
YUL|Montreal|Trudeau International|Canada
YVR|Vancouver|Vancouver International|Canada
MEX|Mexico City|Benito Juárez International|Mexico
CUN|Cancún|Cancún International|Mexico
GRU|São Paulo|Guarulhos|Brazil
EZE|Buenos Aires|Ezeiza|Argentina
BOG|Bogotá|El Dorado|Colombia
LIM|Lima|Jorge Chávez|Peru
DEL|Delhi|Indira Gandhi International|India
BOM|Mumbai|Chhatrapati Shivaji Maharaj|India
BLR|Bengaluru|Kempegowda International|India
HYD|Hyderabad|Rajiv Gandhi International|India
COK|Kochi|Cochin International|India
KHI|Karachi|Jinnah International|Pakistan
LHE|Lahore|Allama Iqbal International|Pakistan
ISB|Islamabad|Islamabad International|Pakistan
DAC|Dhaka|Hazrat Shahjalal|Bangladesh
CMB|Colombo|Bandaranaike International|Sri Lanka
MLE|Malé|Velana International|Maldives
KTM|Kathmandu|Tribhuvan International|Nepal
BKK|Bangkok|Suvarnabhumi|Thailand
HKT|Phuket|Phuket International|Thailand
KUL|Kuala Lumpur|Kuala Lumpur International|Malaysia
SIN|Singapore|Changi|Singapore
CGK|Jakarta|Soekarno-Hatta|Indonesia
DPS|Bali|Ngurah Rai International|Indonesia
MNL|Manila|Ninoy Aquino International|Philippines
SGN|Ho Chi Minh City|Tan Son Nhat|Vietnam
HAN|Hanoi|Noi Bai|Vietnam
HKG|Hong Kong|Hong Kong International|Hong Kong
PEK|Beijing|Capital International|China
PKX|Beijing|Daxing International|China
PVG|Shanghai|Pudong International|China
CAN|Guangzhou|Baiyun International|China
ICN|Seoul|Incheon International|South Korea
NRT|Tokyo|Narita International|Japan
HND|Tokyo|Haneda|Japan
KIX|Osaka|Kansai International|Japan
TPE|Taipei|Taoyuan International|Taiwan
SYD|Sydney|Kingsford Smith|Australia
MEL|Melbourne|Melbourne Airport|Australia
BNE|Brisbane|Brisbane Airport|Australia
PER|Perth|Perth Airport|Australia
AKL|Auckland|Auckland Airport|New Zealand
`.trim().split("\n").map(line => {
  const [code, city, name, country] = line.split("|");
  return { code, city, name, country };
});

// Airports that serve the same city or area, for "Include nearby airports".
window.NEARBY = (() => {
  const groups = [
    ["CAI", "SPX"], ["DXB", "DWC", "SHJ"], ["AUH", "DXB"], ["RUH"], ["JED"], ["HRG"], ["SSH"],
    ["LHR", "LGW", "STN"], ["CDG", "ORY"], ["IST", "SAW"], ["JFK", "EWR", "LGA"], ["MXP"], ["FCO"],
    ["PEK", "PKX"], ["NRT", "HND"], ["DOH"], ["KWI"], ["AMM"], ["BEY"],
  ];
  const map = {};
  groups.forEach(g => g.forEach(code => { map[code] = [...new Set([...(map[code] || []), ...g.filter(x => x !== code)])]; }));
  return map;
})();
