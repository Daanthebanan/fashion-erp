import { sameColorName } from "./photo-color";

export type PaletteColor = { name: string; hex: string };

/**
 * Basiskleuren per reeks, met dezelfde namen als in Stamgegevens. De
 * kleurwaarden zijn een vertrekpunt; in het scherm zijn ze bij te stellen.
 */
export const COLOR_PALETTE: { label: string; colors: PaletteColor[] }[] = [
  {
    label: "Wit en beige",
    colors: [
      { name: "White", hex: "#fafafa" },
      { name: "Off White", hex: "#f4efe4" },
      { name: "Ecru", hex: "#eae0c8" },
      { name: "Beige", hex: "#d9c4a3" },
      { name: "Sand", hex: "#cdb48c" },
      { name: "Stone", hex: "#b8ad9a" },
    ],
  },
  {
    label: "Zwart en grijs",
    colors: [
      { name: "Black", hex: "#17171a" },
      { name: "Anthracite", hex: "#383b40" },
      { name: "Grey", hex: "#808388" },
      { name: "Grey Melange", hex: "#a4a6a8" },
      { name: "Light Grey", hex: "#d0d2d4" },
    ],
  },
  {
    label: "Bruin",
    colors: [
      { name: "Brown", hex: "#6b4630" },
      { name: "Tabacco", hex: "#8a5a34" },
      { name: "Castagne Brown", hex: "#5a2f22" },
      { name: "Camel", hex: "#c19a6b" },
      { name: "Taupe", hex: "#8b7d6f" },
      { name: "Cognac", hex: "#9a4f24" },
      { name: "Chocolate", hex: "#3f261b" },
    ],
  },
  {
    label: "Roze",
    colors: [
      { name: "Pink", hex: "#ec8fb0" },
      { name: "Soft Pink", hex: "#f5cfd8" },
      { name: "Blush", hex: "#e6b9ae" },
      { name: "Old Rose", hex: "#bc7f84" },
      { name: "Fuchsia", hex: "#cf1f7a" },
    ],
  },
  {
    label: "Rood en oranje",
    colors: [
      { name: "Red", hex: "#bf1e2e" },
      { name: "Bordeaux", hex: "#5e1526" },
      { name: "Coral", hex: "#f2705c" },
      { name: "Terracotta", hex: "#b9583a" },
      { name: "Orange", hex: "#ea7424" },
    ],
  },
  {
    label: "Groen",
    colors: [
      { name: "Green", hex: "#2e7d46" },
      { name: "Militaire Green", hex: "#4b5236" },
      { name: "Army Light Green", hex: "#8a9068" },
      { name: "Khaki", hex: "#a39a6b" },
      { name: "Olive", hex: "#66692f" },
      { name: "Sage", hex: "#a5b295" },
      { name: "Mint", hex: "#b5e0cb" },
      { name: "Emerald", hex: "#04724f" },
    ],
  },
  {
    label: "Geel en metallic",
    colors: [
      { name: "Yellow", hex: "#f3cb35" },
      { name: "Soft Yellow", hex: "#f7e8a6" },
      { name: "Mustard", hex: "#c8962a" },
      { name: "Lemon", hex: "#f2e34c" },
      { name: "Gold", hex: "#b8954a" },
      { name: "Silver", hex: "#b9bcc0" },
      { name: "Bronze", hex: "#8a6a3f" },
    ],
  },
  {
    label: "Blauw",
    colors: [
      { name: "Navy Blue", hex: "#1b2a4a" },
      { name: "Navy", hex: "#161f35" },
      { name: "Light Blue", hex: "#a9c8e6" },
      { name: "Cobalt", hex: "#1f45a8" },
      { name: "Denim", hex: "#4a6585" },
      { name: "Sky Blue", hex: "#7fb9e6" },
      { name: "Petrol", hex: "#12505c" },
      { name: "Turquoise", hex: "#2fb3b0" },
    ],
  },
  {
    label: "Paars",
    colors: [
      { name: "Purple", hex: "#5f3185" },
      { name: "Lilac", hex: "#c6b0db" },
      { name: "Plum", hex: "#5b2a4b" },
    ],
  },
];

export function paletteHex(name: string) {
  return COLOR_PALETTE.flatMap((group) => group.colors).find((color) =>
    sameColorName(color.name, name),
  )?.hex;
}
