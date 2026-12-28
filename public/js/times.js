// The times of day a player can choose. Heights are degrees above the horizon.
// gain: how bright the sky is drawn; stars: how much of the night photo shows; key: the sun or moon.
export const TIMES = [
  { id: 'morning', name: 'Morning', sun: 9, heading: [0.75, 0.66], gain: 2.6, cover: 0.6, stars: 0, rain: 0,
    fog: 0xc9c3bd, sky: 0xcfdcf2, ground: 0x6a6450, fill: 2.3, key: 0xffd9ab, keyPower: 3.6, keyFrom: [34, 24, 34] },
  { id: 'day', name: 'Day', sun: 52, heading: [-0.5, 0.86], gain: 5.2, cover: 0.56, stars: 0, rain: 0,
    fog: 0xb4cbe0, sky: 0xd4e6ff, ground: 0x7a7a5c, fill: 1.7, key: 0xfff3df, keyPower: 3.6, keyFrom: [-22, 46, 24] },
  { id: 'evening', name: 'Evening', sun: 3.2, heading: [-0.4, 0.92], gain: 1.15, cover: 0.57, stars: 0.04, rain: 0,
    fog: 0xb0958a, sky: 0xffd3b4, ground: 0x5c5644, fill: 2.3, key: 0xffb27d, keyPower: 3.4, keyFrom: [-20, 24, 46] },
  { id: 'night', name: 'Night', sun: -9, heading: [-0.4, 0.92], gain: 1, cover: 0.57, stars: 0.2, rain: 1,
    fog: 0x263a5e, sky: 0x9db6f0, ground: 0x3a4a44, fill: 2.6, key: 0xc0d2ff, keyPower: 3.2, keyFrom: [33, 36, 24] },
];

export const timeById = (id) => TIMES.find((t) => t.id === id) ?? TIMES[1];
