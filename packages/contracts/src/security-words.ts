// Safety words (security review S5): a few plain words drawn from the server identity key's fingerprint, shown on the
// computer and on the phone that joins by a typed code, so the person can tell the phone reached this very server and
// not a look-alike that relayed the code. A QR already carries the fingerprint and checks it: no words there.
// The same list position on every device, each in its own language (pt-BR words have no diacritics, so nothing reads
// differently on another keyboard or font). One byte of the fingerprint picks each word: 256 words per list.
// Four words by default: 32 bits. With three (24 bits), someone who once saw the fingerprint (an old QR) finds a key
// with the same words in seconds; with four it takes hours, with five days.
import { Result } from "effect"
import { Base64Url } from "effect/encoding"

export const SECURITY_WORDS = {
  "pt-BR": [
    "abelha", "alce", "anta", "arara", "baleia", "besouro", "bode", "boto", "burro", "cabra", "cachorro", "camelo",
    "canguru", "carneiro", "castor", "cavalo", "cegonha", "cobra", "coelho", "coruja", "corvo", "cisne", "esquilo", "foca",
    "formiga", "galo", "gato", "girafa", "golfinho", "gorila", "grilo", "hiena", "javali", "joaninha", "lagarto", "lebre",
    "lhama", "lobo", "lontra", "macaco", "morcego", "mosca", "ovelha", "panda", "papagaio", "pato", "peixe", "pinguim",
    "polvo", "pombo", "porco", "puma", "raposa", "rato", "sapo", "siri", "tatu", "texugo", "tigre", "toupeira",
    "touro", "urso", "vaca", "veado", "zebra", "abacate", "abacaxi", "ameixa", "amora", "banana", "caju", "cereja",
    "coco", "figo", "goiaba", "kiwi", "laranja", "manga", "melancia", "morango", "pera", "pitanga", "uva", "tomate",
    "cenoura", "milho", "batata", "arroz", "queijo", "bolo", "biscoito", "pipoca", "sopa", "mel", "areia", "arco",
    "brisa", "cachoeira", "campo", "caverna", "chuva", "colina", "cometa", "deserto", "duna", "estrela", "floresta", "folha",
    "gelo", "ilha", "lago", "lua", "mar", "montanha", "neve", "nuvem", "onda", "pedra", "planeta", "praia",
    "rio", "rocha", "selva", "serra", "sol", "vale", "vento", "raio", "aurora", "orvalho", "galho", "raiz",
    "semente", "flor", "rosa", "girassol", "cacto", "musgo", "tronco", "agulha", "anel", "ancora", "balde", "bandeira",
    "barco", "bola", "bota", "cadeira", "caixa", "cama", "caneca", "caneta", "carro", "carta", "casaco", "chave",
    "cinto", "copo", "corda", "escada", "espelho", "faca", "farol", "garfo", "garrafa", "guitarra", "janela", "lanterna",
    "livro", "mala", "martelo", "mesa", "mochila", "moeda", "panela", "pente", "piano", "porta", "prato", "sino",
    "tambor", "tapete", "tesoura", "trem", "vela", "violino", "apito", "bicicleta", "caderno", "colher", "envelope", "foguete",
    "globo", "harpa", "lupa", "mapa", "navio", "pipa", "quadro", "sacola", "tenda", "trompete", "vassoura", "viola",
    "castelo", "cidade", "fazenda", "jardim", "ponte", "porto", "torre", "museu", "escola", "mercado", "padaria", "azul",
    "verde", "amarelo", "branco", "preto", "roxo", "cinza", "dourado", "prata", "bambu", "baoba", "cacau", "canela",
    "cravo", "gengibre", "hortela", "jasmim", "lavanda", "lirio", "louro", "palmeira", "pinheiro", "salgueiro", "carvalho", "cedro",
    "algodao", "seda", "linho", "veludo", "cristal", "diamante", "esmeralda", "rubi", "safira", "perola", "marfim", "bronze",
    "cobre", "ferro", "ouro", "argila"
  ],
  en: [
    "ant", "bear", "bee", "bison", "camel", "cat", "cobra", "cow", "crab", "crane", "crow", "deer",
    "dog", "dolphin", "donkey", "duck", "eagle", "eel", "elk", "falcon", "ferret", "finch", "fox", "frog",
    "gecko", "goat", "goose", "gorilla", "hare", "hawk", "heron", "horse", "koala", "lamb", "lemur", "lion",
    "llama", "lobster", "lynx", "mole", "moose", "mouse", "mule", "newt", "otter", "owl", "ox", "panda",
    "parrot", "pelican", "penguin", "pig", "pony", "puma", "quail", "rabbit", "raven", "robin", "salmon", "seal",
    "shark", "sheep", "snail", "snake", "spider", "squid", "swan", "tiger", "toad", "trout", "turkey", "turtle",
    "viper", "walrus", "wasp", "whale", "wolf", "wren", "yak", "zebra", "apple", "apricot", "bagel", "banana",
    "bean", "berry", "bread", "butter", "cake", "carrot", "cherry", "cocoa", "coconut", "cookie", "corn", "grape",
    "honey", "lemon", "lime", "mango", "melon", "olive", "onion", "orange", "peach", "pear", "pepper", "plum",
    "potato", "pumpkin", "rice", "salad", "soup", "tomato", "waffle", "beach", "breeze", "canyon", "cliff", "cloud",
    "comet", "coral", "desert", "dune", "earth", "forest", "frost", "glacier", "hill", "island", "lake", "leaf",
    "meadow", "moon", "ocean", "pebble", "planet", "rain", "river", "rock", "sand", "snow", "star", "stone",
    "storm", "sun", "thunder", "valley", "wave", "wind", "root", "seed", "flower", "rose", "tulip", "cactus",
    "moss", "maple", "oak", "pine", "willow", "anchor", "arrow", "badge", "basket", "bell", "bicycle", "blanket",
    "boat", "bottle", "bridge", "brush", "bucket", "button", "camera", "candle", "castle", "chair", "clock", "coin",
    "compass", "crown", "cup", "desk", "drum", "engine", "feather", "flag", "fork", "glove", "guitar", "hammer",
    "harp", "helmet", "jacket", "kettle", "key", "kite", "ladder", "lamp", "lantern", "lens", "magnet", "map",
    "mirror", "needle", "notebook", "paddle", "pencil", "piano", "pillow", "pipe", "plate", "pocket", "rocket", "rope",
    "saddle", "scarf", "shield", "ship", "shovel", "spoon", "tent", "ticket", "torch", "tower", "train", "trumpet",
    "umbrella", "violin", "wagon", "wallet", "whistle", "window", "amber", "blue", "crimson", "gold", "green", "indigo",
    "ivory", "silver", "violet", "bamboo", "cinnamon", "ginger", "jasmine", "lavender", "lily", "palm", "cedar", "cotton",
    "silk", "linen", "velvet", "crystal"
  ]
} as const satisfies Record<string, ReadonlyArray<string>>
export type SecurityWordsLanguage = keyof typeof SECURITY_WORDS
export const SECURITY_WORDS_COUNT = 4

// The words for a fingerprint (base64url SHA-256, 43 characters): its first `count` bytes, one word each.
export function securityWords(fingerprint: string, language: SecurityWordsLanguage = "en", count = SECURITY_WORDS_COUNT): ReadonlyArray<string> {
  const bytes = Result.getOrThrow(Base64Url.decode(fingerprint))
  if (bytes.length < count) throw new Error("fingerprint too short")
  const list: ReadonlyArray<string> = SECURITY_WORDS[language]
  return [...bytes.slice(0, count)].map((b) => list[b]!)
}
