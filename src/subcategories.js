// Fiecare magazin isi numeste altfel tipurile de produse; le aducem la aceleasi grupe, in romana.
const { fold } = require('./text');

const ACCESSORIES = 'Accesorii';
const OTHER = 'Altele';

// Prima regula care se potriveste castiga, deci ordinea conteaza (ex. "waistcoat" inainte de "coat").
const RULES = {
  haine: [
    [/ papuc| slipper/, 'Papuci'],
    [/ adidas| sneaker| (sport|running) shoes/, 'Adidași'],
    [/ ghete| cizm| botin| boot/, 'Ghete & Cizme'],
    [/ pantofi| sandal| incaltaminte| shoes| footwear| balerini| mocasin/, 'Pantofi & Sandale'],
    [/ costume de baie| swim/, 'Costume de baie'],
    [/ colant| dresuri| leggings/, 'Colanți & Dresuri'],
    [/ gent| hand ?bag| bag | rucsac| rucksack/, 'Genți'],
    [/ caciul| sepci| fular| manus| curele| accesorii| bijuter/, ACCESSORIES],
    [/ lenjer| pijama| soset/, 'Lenjerie & Șosete'],
    [/ rochi| dress| salopet| jumpsuit/, 'Rochii & Salopete'],
    [/ fust| skirt/, 'Fuste'],
    [/ blug| jeans/, 'Blugi'],
    [/ pantaloni scurti| bermuda| shorts/, 'Pantaloni scurți'],
    [/ pantaloni| trousers/, 'Pantaloni'],
    [/ sacou| costum| blazer| vest| waistcoat/, 'Sacouri & Costume'],
    [/ hanorac| trening| sweatshirt| fleece/, 'Hanorace & Treninguri'],
    [/ pulover| cardigan| tricotaj| sweater/, 'Pulovere & Cardigane'],
    [/ tricou| t shirt| top| maiou| bustier| body| polo | corset/, 'Tricouri & Topuri'],
    [/ camas| bluz| shirt| overshirt/, 'Cămăși & Bluze'],
    [/ palto| coat/, 'Paltoane'],
    [/ geci| geac| jacket| jachet| huntress/, 'Geci'],
  ],
  cosmetice: [
    [/ lumanar| odorizant/, 'Lumânări & Odorizante'],
    [/ suport| portofel| pensul| burete| elastic| aparat | dispozitiv/, ACCESSORIES],
    [/ unghi| top coat/, 'Unghii'],
    [/ sampon| par | parului /, 'Îngrijire păr'],
    [/ balsam leave| spray volum/, 'Îngrijire păr'],
    [/ parfum| apa de toaleta| colonie| spray de corp/, 'Parfumuri'],
    [/ buze| tus de ochi| ruj| gloss| fard| mascara| eyeliner| creion| fond de ten| corector| corectoare| pudra| primer| iluminator| gene | machiaj/, 'Machiaj'],
    [/ (gel|spuma|ulei) de dus| sapun| spuma de baie| bomba de baie| aditiv de baie| sare /, 'Baie & Duș'],
    [/ fata | facial| ten | ochi | demachi| micelar| ser | masca| imbatranire| crema de noapte| crema de curatare/, 'Îngrijire față'],
    [/ corp | maini | picioare | exfoliant| deodorant| vergeturi| autobronz| depil| crema de ras| balsam| ingrijire personala| crema /, 'Îngrijire corp'],
    [/ sanatate/, 'Sănătate'],
  ],
  // iPhone, iPad, Mac si Apple Watch raman separate: asa le cauta oamenii la iStyle
  tehnologie: [
    [/ aspiratoare/, 'Aspiratoare'],
    [/ monitor| studio display/, 'Monitoare'],
    [/ software/, 'Laptop & IT'],
    [/ airtag/, ACCESSORIES],
    [/ ingrijirea parului/, 'Îngrijire păr'],
    [/ oale| forme de copt| prajitoare| sandwich| tocatoare| friteuze| ingenio| gatit/, 'Bucătărie'],
    [/ calca| cantar| purificatoare| electrocasnice| tuns iarba/, 'Electrocasnice'],
  ],
};
const TECH_KEPT = ['iPhone', 'iPad', 'Mac', 'Apple Watch', 'Audio', 'Gaming', 'Laptop & IT', 'Telefoane & Wearables', ACCESSORIES];

// Denumiri care nu spun tipul exact; aici conteaza numele produsului.
const VAGUE = /^ (pantofi|incaltaminte|shoes|footwear|jacket|cosmetice|idei de cadouri|altele) $/;

function normalizeSubcategory(categorySlug, raw, name) {
  const rules = RULES[categorySlug];
  if (!rules) return raw || OTHER;
  if (TECH_KEPT.includes(raw) && categorySlug === 'tehnologie') return raw;

  const find = (text) => rules.find(([pattern]) => pattern.test(text))?.[1];
  const key = fold(raw);
  if (key.trim() === '' || VAGUE.test(key)) return find(fold(name)) || find(key) || OTHER;
  return find(key) || find(fold(name)) || OTHER;
}

module.exports = { normalizeSubcategory };
