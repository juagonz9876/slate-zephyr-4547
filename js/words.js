// Everyday words for suggested passphrases. Four of these give about 36 bits, far more than a short number.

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

/** An unbiased random number below `max`, from the device's secure generator. */
function below(max) {
  const limit = Math.floor(2 ** 32 / max) * max;
  for (;;) {
    const [n] = crypto.getRandomValues(new Uint32Array(1));
    if (n < limit) return n % max;
  }
}

export const suggestPassphrase = (count = 4) => Array.from({ length: count }, () => WORDS[below(WORDS.length)]).join(' ');
