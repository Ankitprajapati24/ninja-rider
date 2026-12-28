// The riders you can choose, and the ones you fight. Original characters.
// speed, power and health scale the shared rules; special is the rage move:
//   storm: a star at every target around you. dash: a burst of speed that cuts whatever it passes.
//   slam: one shockwave around the horse.
export const FIGHTERS = [
  {
    id: 'kaito', clan: '#2b3563', name: 'Kaito', title: 'Shadow ninja', bio: "Raised in the shadows of the mountain temple. Fast hands, quiet steps.", speed: 1, power: 1, health: 100,
    special: { name: 'Shuriken storm', text: 'Throws a star at every enemy around you.', kind: 'storm', damage: 45 },
    cloth: 0x1b2030, wrap: 0x2c3346, accent: 0xc4231c, skin: 0xd7a47c, metal: 0x8d949c,
    head: 'hood', weapon: 'katana', build: 1, coat: 0x6b3d1f, blanket: 0x7d1512,
  },
  {
    id: 'ren', clan: '#8a1c17', name: 'Ren', title: 'Iron samurai', bio: "The last guard of a fallen castle. His armour has never broken.", speed: 0.96, power: 1.1, health: 125,
    special: { name: 'Dragon cut', text: 'Dashes forward and cuts everything in the way.', kind: 'dash', time: 0.7, speed: 24, reach: 3.6, damage: 60 },
    cloth: 0x22252e, wrap: 0x8f1f1a, accent: 0xb3261e, skin: 0xe0b08a, metal: 0xc79a3a,
    head: 'kabuto', weapon: 'katana', build: 1.05, armour: 0x9c1f1a, coat: 0x1c1a1c, blanket: 0x2b3f7a,
  },
  {
    id: 'veera', clan: '#7d1a4c', name: 'Rani Veera', title: 'Warrior queen', bio: "A queen who leads from the front. No horse is faster than hers.", speed: 1.1, power: 0.95, health: 95,
    special: { name: 'Royal charge', text: 'Gallops at full power and tramples enemies.', kind: 'dash', time: 3.5, speed: 17, reach: 2.6, damage: 32 },
    cloth: 0x0f6b5c, wrap: 0xd9a531, accent: 0xe8447a, skin: 0xb5794e, metal: 0xe8b740,
    head: 'crown', weapon: 'talwar', build: 0.96, armour: 0xd9a531, cape: 0xd12f63, coat: 0xe6ded0, blanket: 0xb01f55,
  },
  {
    id: 'balu', clan: '#94430c', name: 'Balu Pehelwan', title: 'Mace wrestler', bio: "Champion of a hundred wrestling pits. One swing ends most fights.", speed: 0.92, power: 1.35, health: 140,
    special: { name: 'Earth slam', text: 'Hits the ground and shakes every enemy nearby.', kind: 'slam', reach: 10, damage: 60 },
    cloth: 0xa5673c, wrap: 0xa5673c, accent: 0xff8a1f, skin: 0xa5673c, metal: 0xe0a83a,
    head: 'turban', weapon: 'mace', build: 1.14, trousers: 0xd8362a, coat: 0x8a5a33, blanket: 0xe07a18,
  },
];

// The leader of the last wave.
export const WARLORD = {
  id: 'warlord', name: 'The Warlord', speed: 0.94, power: 1.5, health: 420, size: 1.24,
  cloth: 0x17171b, wrap: 0x2a1416, accent: 0x8c0f0f, skin: 0x8f5a4a, metal: 0xb08a3a,
  head: 'kabuto', weapon: 'mace', build: 1.16, armour: 0x2b0d10, cape: 0x5e0c10, coat: 0x111012, blanket: 0x4a0a0d,
};

export const fighterById = (id) => FIGHTERS.find((f) => f.id === id) ?? FIGHTERS[0];
