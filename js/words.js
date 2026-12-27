// Everyday words for suggested passphrases. Four of these give about 36 bits, far more than a short number.
// The Spanish list only has words that are never written with an accent or ñ. Otherwise someone who spells one correctly later would be locked out. A passphrase opens the budget in any language.

import { language } from './text.js';

export const WORDS = `
acorn actor album alley amber anchor ankle apple apron arch arrow aspen atlas attic autumn avocado awning axle
bacon badge bagel bakery balcony ballad bamboo banana banjo barley barn basil basket bathtub beach beacon beads
beaver bench berry bicycle biscuit blanket blazer blossom blueberry boat bonfire bonnet bookcase boots bottle
boulder bouquet bowl bracelet branch brass bread breeze brick bridge broccoli bronze brook broom brush bubble
bucket buckle buffalo bugle bundle bunny burrow butter button cabin cable cactus camel camera canal candle canoe
canvas canyon caramel caravan carpet carrot castle cedar celery cello cereal chalk chapel cheddar cherry chess
chestnut chimney chorus cider cinema cinnamon circle citrus clarinet clay cliff clock cloud clover coach coast
cobalt cobbler cocoa coconut coffee collar comet compass copper coral corner cosmos cottage cotton cousin cradle
crane crater crayon cream creek cricket crimson crown crystal cumin cupboard curtain cushion cycle cymbal daisy
dancer dawn deck denim desert dessert diamond dinner dolphin domino donkey doorbell dough dragon drawer dream
drift drum duckling dune dusk eagle earring easel echo eclipse elbow elevator elm ember emerald engine evening
fabric falcon feather fern ferry fiddle field fig finch firefly fjord flag flamingo flannel flint flower flute
foam folder forest fork fossil fountain fox freckle frost fruit galaxy garage garden garlic garnet gazebo geyser
ginger giraffe glacier glider globe glove goblet goose gourd granite grape gravel guitar gull hamlet hammock
hamster harbor harp harvest hazel hedge helmet heron hiking hill honey hopscotch horizon hornet hotel hummus
iceberg icicle igloo indigo inkwell iris island ivory ivy jacket jaguar jasmine jelly jersey jigsaw journal
juggler juice jungle juniper kayak kettle keyboard kiosk kitchen kite kitten kiwi koala ladder ladybug lagoon
lantern larch lasagna laundry lava lavender leaf lemon lentil leopard library lilac lily linen lizard llama
lobster locket lodge lotus lullaby lumber lunch magnet magnolia mango maple marble marigold market marmalade
marsh mascot meadow melody melon mermaid meteor mill mint mirror mitten mocha monkey moon moose mosaic moss
motor mountain muffin mural museum mushroom mustard napkin nectar needle nest noodle notebook nutmeg oak oasis
oatmeal ocean octopus olive onion opal opera orange orbit orchard orchid origami osprey otter owl oyster paddle
padlock pajamas palace palette pancake panda pansy papaya paper parade parrot parsley pasta pastry patio peach
peacock peanut pearl pebble pecan pelican pencil penguin pepper petal piano pickle picnic pigeon pillow pilot
pine pistachio plaid planet plaza plum pocket poem polka pond pony poplar poppy porch postcard potato pottery
prairie pretzel primrose puddle puffin pumpkin puppet puzzle pyramid quail quartz quilt rabbit raccoon radio
radish raft rainbow raisin ranch raven recipe reed ribbon rice ripple river robin rocket rooster rose rowboat
ruby rug saddle saffron sage sailor salad salmon sandal sandwich sapphire satin saucer scarf scooter seagull
seashell seaweed sesame shadow shelf shell sherbet shoelace shovel silver skate sketch skillet sleigh slipper
snowflake socks sofa sparrow spinach spiral sponge spoon spruce squash squirrel stable starfish station stone
stool stream sugar summer sundial sunflower sunset swan sweater swing syrup table tambourine tango teacup teapot
telescope tent terrace thimble thistle thunder ticket tiger timber toast tomato topaz tractor trail train
treasure triangle trombone trumpet tulip tunnel turnip turquoise turtle tuxedo twilight ukulele umbrella unicorn
valley vanilla velvet village vine violet violin volcano waffle wagon walnut walrus waterfall wheat whisker
whistle willow windmill window winter wizard wombat woodland wool wreath yarn yogurt zebra zinnia zipper`.trim().split(/\s+/);

export const SPANISH_WORDS = `
abanico abeja abeto abrigo abril acacia aceite aceituna acequia acero acorde actor acuario adobe adorno aduana agenda
agosto aguacate aguja ajedrez ajo alacena alambre alameda albahaca alberca alcachofa alcoba aldea aleta alfiler
alfombra alforja aliento aljibe almanaque almeja almendra almirante almohada alpaca altar altavoz amapola amarillo
amigo anchoa ancla andamio anillo antena antorcha anzuelo apio aplauso arado arandela araucaria arbusto arcilla arco
ardilla arena armadura armario arpa arroyo arroz artista asado asiento aspiradora astro atlas atril aurora avellana
avena avestruz avispa azafata azahar azotea azucena azul azulejo babero baile balanza baldosa ballena ballesta balsa
bambalina banco bandeja bandera banjo banqueta barandilla barca barco barniz barrera barril barro bastidor batido
batidora batuta bellota berenjena berro biblioteca bicicleta bigote billete bisonte bizcocho blanco bloque blusa
bocina bodega bolero bolsa bolsillo bombilla bonete bordado bosque bosquejo bota botella brazalete brisa brocha broche
bronce bucle bufanda burbuja butaca caballo cabina cable cabra cacahuate cacao cacerola cadena cafetera caja calabaza
calandria caldera caldo calendario calesa caleta caliza camarote camello camilla camino camisa campana campo canario
canasta canasto candado candelabro canela cangrejo canica canoa caoba capullo caracol caramelo cardo carnaval carpa
carpeta carreta carretilla carruaje carrusel carta cartel cartera casaca cascabel cascada casco castillo castor
catarata caverna cazuela cebada cebolla cebra cedro ceja cemento cena centeno cepillo cera cereal cereza cerezo
cerradura cerrojo cesta chaleco chaqueta charco chimenea chispa chocolate churro cielo ciervo cigarra cima cincel cine
cinta circo ciruela cisne ciudadela clarinete clavel clavija clavo cobre cocina coco cocodrilo codorniz cofre cohete
colina collar colmena columna columpio cometa comino compota concierto conejo confeti copa coral corcho cordel cordero
cordillera corneta corona corral cortina cosecha crema cristal cuaderno cuadro cuarzo cubeta cubo cuchara cuento
cuerda dado danza dardo dedal delantal desayuno desierto despensa destello diadema diamante diario dibujo diciembre
diente disco disfraz dromedario ducha dulce duna durazno eclipse elefante elote embudo empanada encaje enchufe encina
enebro enero engranaje enjambre ensalada erizo ermita escalera escarabajo escarcha escoba escritorio escudo escuela
escultor esfera esmeralda espada espejo espiga espinaca espiral esponja espuma esquina establo estampa estanque
estante estatua estera estrella estribo estuche estufa falda faro farol farola febrero felpudo feria fideo fiesta
flamenco flauta flecha flor florero flotador foca fogata follaje foro fragata frambuesa fresa fresno frijol fruta
fuego fuelle fuente funda gabardina gacela gaita galleta galope gancho ganso garabato garbanzo garrafa garza gaviota
gelatina gemelo geranio gigante girasol glaciar globo golondrina gorra gota gotera granero granito granja grapadora
grillo gruta guacamaya guante guijarro guinda guirnalda guisante guiso guitarra gusano hacha hamaca harina hebilla
helado helecho heno herradura herrero hielo hierba hierro higo higuera hilo hocico hoguera hoja hojaldre hongo hormiga
hormiguero horno hortaliza huella huerta huerto iguana imagen impresora incienso invierno isla jabalina jacinto jaguar
jarabe jarra jaula jengibre jilguero jinete jirafa jornada joya jugo juguete julio junco junio kiwi koala ladrillo
lagartija lago laguna lana lancha langosta langostino laurel lava lavanda lazo leche lechera lechuga lechuza lente
lentejas leopardo letrero levadura libreta libro licuadora lienzo limonada linaza linterna lirio llama llanura llave
llavero lluvia lobo locomotora lombriz lona loro lucero luna lupa maceta madera madreselva maestro magnolia maleta
maleza malla manada mandarina manecilla mango manguera mantel manzana manzano mapa mapache maqueta maraca marco marea
margarita marinero mariposa marmota martillo marzo matraz mazorca mecedora mecha medalla medusa melena membrillo menta
mercado merengue merienda mermelada mesa meseta miel mimbre mirador mirlo mochila mochuelo mofeta molde molinillo
molino monasterio moneda monedero montura morado morral mosaico mosquitero mostaza motor mueble muelle muralla musgo
nabo naranja naranjo narciso nardo navaja navio nevera nido niebla nieve nogal noria nota novela noviembre novillo
nube nudo nuez nutria oasis oboe octubre oleaje olivo olla onda orca orilla oro orquesta oruga oso ostra ovillo paella
pajarera pala palacio palanca paleta palmera palmito paloma panadero panal panda pandereta pandero panel pantalla
pantano pantera papel papelera paquete paraguas parque pasarela pasillo pasta pastel patineta patinete patio pato pavo
pecera pedal peine pelota peluche pepino pera peral percha perejil perinola perla persiana pescador pesebre pestillo
piano piedra pimienta pimiento pinar pincel pino pintor pintura pinza piragua pirata piscina pistacho pizarra pizza
plancha planeta planta plata platillo plato playa pluma polea polen polvo pomelo poncho portal postal postre potro
pozo pradera primavera puente puerro puerta puerto pulgar pulpo pulsera pupitre quesadilla queso quilla quiosco racimo
radio rama ramo rana raqueta rastrillo rebanada rebozo receta recreo red regadera regla relato relieve reloj remache
remo remolacha remolino repisa resorte retrato ribera ribete ritmo rizo roble roca rodillo romero ronda ropero rosal
rosca rosquilla rueda ruta salero salsa salvia sandalia sapo sardina sauce secadora seda selva semilla sendero
septiembre serenata serpentina serpiente serrucho seta silbato silbido silla sirena sirope sobremesa solapa sombra
sombrero sonaja sonajero sonido sopa sorpresa surco tabique tablado tablero taburete taller tamal tambor tambora tapa
tapete tapiz tarima tarjeta tarro tarta taxi taza teatro techo teclado tejado telar telescopio templo temporal
tendedero tenedor terciopelo termo ternero terraza tesoro tetera tienda tierra tigre tijeras timbal timbre tinaja
tinta tinte tirita tiza toalla tomate tomillo topacio topo tornillo torno toro toronja torre torrente tortuga tostada
tostador tractor traje trapecio trapo travesura trenza trigo trineo trompeta trompo tronco trono trucha tuerca
turquesa uniforme urraca uva vaca vainilla vajilla valija valla valle vapor varita vela velero veleta venado venda
vendaval ventana ventisca verano vereda vestido vidrio viento vinagre viola violeta visera vitrina volante yate yegua
yema yeso yogur yunque yute zafiro zanahoria zapatilla zapato zarza zarzamora zorro zorzal zueco zumo`.trim().split(/\s+/);

/** An unbiased random number below `max`, from the device's secure generator. */
function below(max) {
  const limit = Math.floor(2 ** 32 / max) * max;
  for (;;) {
    const [n] = crypto.getRandomValues(new Uint32Array(1));
    if (n < limit) return n % max;
  }
}

export const suggestPassphrase = (count = 4, words = language === 'es' ? SPANISH_WORDS : WORDS) => Array.from({ length: count }, () => words[below(words.length)]).join(' ');
