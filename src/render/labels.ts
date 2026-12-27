import { CanvasTexture, SRGBColorSpace } from "three";

const SIZE = 1024;
const FONT = '"Bahnschrift", "DIN Alternate", "Roboto Condensed", "Segoe UI", sans-serif';
type Uv = [number, number, number, number];

/** Everything that is printed on the panels: words and the faces of the dials, drawn once into one picture. */
export class Labels {
  readonly texture: CanvasTexture;
  private g: CanvasRenderingContext2D;
  private words = new Map<string, { uv: Uv; ratio: number }>();
  private x = 0;
  private y = 0;
  private row = 0;

  constructor() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    this.g = canvas.getContext("2d")!;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  private place(w: number, h: number): { x: number; y: number; uv: Uv } {
    if (this.x + w > SIZE) {
      this.x = 0;
      this.y += this.row;
      this.row = 0;
    }
    const { x, y } = this;
    this.x += w;
    this.row = Math.max(this.row, h);
    if (y + h > SIZE) throw new Error("The labels do not fit into their picture any more.");
    return { x, y, uv: [x / SIZE, 1 - (y + h) / SIZE, (x + w) / SIZE, 1 - y / SIZE] };
  }

  /** `ratio`: how wide it is for its height. */
  word(s: string, color: string): { uv: Uv; ratio: number } {
    const key = `${s}|${color}`;
    let had = this.words.get(key);
    if (had) return had;
    const { g } = this;
    const H = 30;
    g.font = `600 25px ${FONT}`;
    const w = Math.ceil(g.measureText(s).width) + 8;
    const { x, y, uv } = this.place(w, H);
    // The same colour around the letters, or their edges would turn dark.
    g.fillStyle = color;
    g.globalAlpha = 0.004;
    g.fillRect(x, y, w, H);
    g.globalAlpha = 1;
    g.textBaseline = "middle";
    g.textAlign = "left";
    g.fillText(s, x + 4, y + H / 2 + 1);
    had = { uv, ratio: w / H };
    this.words.set(key, had);
    return had;
  }

  dial({ title, marks, red = 2, low = false }: { title: string; marks: string[]; red?: number; low?: boolean }): Uv {
    const { g } = this;
    const S = 200;
    const { x, y, uv } = this.place(S, S);
    g.save();
    g.translate(x + S / 2, y + S / 2);
    g.fillStyle = "#0c0e10";
    g.beginPath();
    g.arc(0, 0, S / 2 - 1, 0, Math.PI * 2);
    g.fill();
    const at = (t: number): number => ((135 + 270 * t) * Math.PI) / 180;
    // The part where it gets dangerous.
    if (red < 1) {
      g.strokeStyle = "#e0402c";
      g.lineWidth = 8;
      g.beginPath();
      g.arc(0, 0, 84, at(low ? 0 : red), at(low ? 1 - red : 1));
      g.stroke();
    }
    g.strokeStyle = g.fillStyle = "#efe9d8";
    const n = (marks.length - 1) * 5;
    for (let i = 0; i <= n; i++) {
      const a = at(i / n);
      const big = i % 5 === 0;
      g.lineWidth = big ? 5 : 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * 90, Math.sin(a) * 90);
      g.lineTo(Math.cos(a) * (big ? 74 : 81), Math.sin(a) * (big ? 74 : 81));
      g.stroke();
    }
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `600 25px ${FONT}`;
    marks.forEach((m, i) => {
      const a = at(i / (marks.length - 1));
      g.fillText(m, Math.cos(a) * 56, Math.sin(a) * 56);
    });
    g.font = `600 19px ${FONT}`;
    g.fillStyle = "#ffb347";
    g.fillText(title, 0, 76);
    g.restore();
    return uv;
  }
}
