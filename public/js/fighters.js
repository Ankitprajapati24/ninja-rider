// The riders you can choose, and the ones you fight. Original characters.
// speed, power and health scale the shared rules; special is the rage move:
//   storm: a star at every target around you. dash: a burst of speed that cuts whatever it passes.
//   slam: one shockwave around the horse.
export const FIGHTERS = [
  {
    id: 'kaito', name: 'Kaito', title: 'Shadow ninja', speed: 1, power: 1, health: 100,
    special: { name: 'Shuriken storm', kind: 'storm', damage: 45 },
    cloth: 0x1b2030, wrap: 0x2c3346, accent: 0xc4231c, skin: 0xd7a47c, metal: 0x8d949c,
    head: 'hood', weapon: 'katana', build: 1, coat: 0x6b3d1f, blanket: 0x7d1512,
  },
  {
    id: 'ren', name: 'Ren', title: 'Iron samurai', speed: 0.96, power: 1.1, health: 125,
    special: { name: 'Dragon cut', kind: 'dash', time: 0.7, speed: 24, reach: 3.6, damage: 60 },
    cloth: 0x22252e, wrap: 0x8f1f1a, accent: 0xb3261e, skin: 0xe0b08a, metal: 0xc79a3a,
    head: 'kabuto', weapon: 'katana', build: 1.05, armour: 0x9c1f1a, coat: 0x1c1a1c, blanket: 0x2b3f7a,
  },
  {
    id: 'veera', name: 'Rani Veera', title: 'Warrior queen', speed: 1.1, power: 0.95, health: 95,
    special: { name: 'Royal charge', kind: 'dash', time: 3.5, speed: 17, reach: 2.6, damage: 32 },
    cloth: 0x0f6b5c, wrap: 0xd9a531, accent: 0xe8447a, skin: 0xb5794e, metal: 0xe8b740,
    head: 'crown', weapon: 'talwar', build: 0.96, armour: 0xd9a531, cape: 0xd12f63, coat: 0xe6ded0, blanket: 0xb01f55,
  },
  {
    id: 'balu', name: 'Balu Pehelwan', title: 'Mace wrestler', speed: 0.92, power: 1.35, health: 140,
    special: { name: 'Earth slam', kind: 'slam', reach: 10, damage: 60 },
    cloth: 0xa5673c, wrap: 0xa5673c, accent: 0xff8a1f, skin: 0xa5673c, metal: 0xe0a83a,
    head: 'turban', weapon: 'mace', build: 1.14, trousers: 0xd8362a, coat: 0x8a5a33, blanket: 0xe07a18,
  },
];

export const fighterById = (id) => FIGHTERS.find((f) => f.id === id) ?? FIGHTERS[0];
