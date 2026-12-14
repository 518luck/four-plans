import type { RegionalPiece } from "./regions.ts";
import type { Layer } from "./sceneryArt.ts";

// The same 120 × 64 view box and paths are used by SVG previews and Canvas.
export function regionalArt(id: RegionalPiece, season: number, dark: boolean) {
  const layers: Layer[] = [];
  const paint = (
    d: string,
    fill: string,
    opacity = 1,
    transform?: Layer["transform"],
  ) => layers.push({ d, fill, opacity, transform });
  const ink = dark ? "#94aab0" : "#374e56",
    paper = dark ? "#cad4cd" : "#fffdf2",
    wood = "#925d3b",
    sand = "#e1b475",
    water = "#71a8b1";
  const green = ["#789995", "#80a67a", "#488269", "#bc8847"][season];
  const mist =
    "M1 55L15 40 21 42 39 19 45 24 49 21 71 43 88 28 95 35 99 34 119 56Z";
  const ripples =
    "M1 54Q30 51 63 54T119 54L86 57 93 59 40 59 53 57ZM15 61H56L23 63ZM70 62H100L78 64Z";
  const roof = "M-20 -19Q-16 -17 -10 -25H9Q15 -18 20 -19L15 -16H-16Z";
  function house(x: number, y: number, s: number, wall: string) {
    const at: [number, number, number] = [x, y, s];
    paint("M-15 0V-18H15V0Z", wall, 1, at);
    paint("M5 0V-18H15V0Z", ink, 0.2, at);
    paint(roof, ink, 1, at);
    paint("M-11 -7V-13H-6V-7ZM-3 0V-12H2V0ZM8 -7V-13H11V-7Z", ink, 0.91, at);
    paint("M-10 -8V-12H-7V-8Z", sand, 0.95, at);
  }
  function pine(x: number, y: number, s: number) {
    paint(
      "M-1 0V-7H-12L-5 -16H-9L-4 -23H-6L0 -37L7 -23H4L10 -15H6L12 -7H1V0Z",
      ink,
      0.85,
      [x, y, s],
    );
  }
  if (id === "canal") {
    paint(mist, green, 0.23);
    house(31, 52, 0.94, paper);
    house(80, 51, 1.32, paper);
    house(55, 54, 0.76, paper);
    house(102, 54, 0.69, paper);
    paint("M14 52V32H18V28H22V32H25V52ZM65 51V24H69V19H73V24H76V51Z", paper);
    paint(
      "M12 32H17V28H23V31H26V33H21V30H19V34H12ZM63 24H68V18H74V23H78V25H72V20H70V26H63Z",
      ink,
    );
    paint(ripples, water, 0.8);
    paint("M18 55L37 56 29 60ZM66 54L96 55 76 59Z", ink, 0.3);
  } else if (id === "sampan") {
    paint(ripples, water, 0.85);
    paint("M7 54Q29 37 12 13L20 26 31 18 21 31Q25 42 17 54Z", ink, 0.85);
    for (let i = 0; i < 8; i++)
      paint("M0 0Q8 7 2 27Q4 8 -4 3Z", green, 0.74, [
        6 + i * 5,
        14 + Math.cos(i) * 4,
        0.7 + (i % 3) * 0.24,
      ]);
    paint("M26 45Q67 53 111 42L97 53H44Z", wood);
    paint("M46 47Q47 26 58 28L81 28Q91 30 91 46Z", ink);
    paint("M47 47Q49 16 61 46ZM94 47L112 22 114 23Z", "#252f33");
    paint(
      "M62 29Q68 34 68 46H66Q66 34 62 29ZM75 29Q82 34 82 46H80Q80 34 75 29Z",
      sand,
      0.88,
    );
  } else if (id === "tea" || id === "terraces") {
    paint(mist, green, 0.28);
    const tea = id === "tea";
    paint("M3 54Q32 13 63 28Q95 10 118 55L55 61Z", tea ? green : water, 0.58);
    if (tea) {
      house(77, 29, 0.57, paper);
      pine(93, 32, 0.48);
    }
    for (const [x, y, s] of [
      [20, 28, 0.62],
      [14, 32, 0.74],
      [10, 37, 0.8],
      [3, 43, 0.95],
      [0, 50, 1],
    ]) {
      const at: [number, number, number] = [x, y, s];
      paint(
        "M1 6Q24 -7 48 1T116 3Q85 16 48 7T1 8Z",
        tea ? green : water,
        0.93,
        at,
      );
      paint(
        "M1 6Q23 -8 48 1T116 3Q83 14 48 4T1 6Z",
        tea ? "#355e48" : sand,
        0.86,
        at,
      );
    }
    if (!tea) {
      pine(24, 49, 0.86);
      pine(33, 47, 0.52);
    } else
      paint(
        "M25 59Q72 52 56 46Q40 39 64 31Q45 40 60 44Q84 52 44 60Z",
        sand,
        0.78,
      );
  } else if (id === "arcade") {
    for (const [x, y, wall] of [
      [15, 15, sand],
      [46, 8, paper],
      [77, 18, "#cd8a67"],
    ] as const) {
      paint("M0 0H30V39H0Z", wall, 1, [x, y, 1]);
      paint(
        "M-2 1H32V4H-2ZM-1 20H31V22H-1ZM4 39V31A5 6 0 0 1 14 31V39ZM17 39V31A5 6 0 0 1 27 31V39ZM5 17V8H11V17ZM18 17V8H24V17Z",
        ink,
        0.9,
        [x, y, 1],
      );
      paint("M2 0H28V-3H20Q15 -11 10 -3H2Z", wall, 1, [x, y, 1]);
    }
    paint("M15 54H45V47H76V57H107V59H15Z", ink, 0.32);
  } else if (id === "palms") {
    paint(ripples, water);
    paint("M6 55Q34 39 76 55L40 59Z", sand);
    for (const at of [
      [31, 52, 1],
      [56, 51, 0.72],
    ] as const) {
      paint("M-3 0Q7 -20 0 -35Q10 -25 2 0Z", wood, 0.94, [...at]);
      paint(
        "M1 -33Q-19 -38 -22 -22Q-12 -31 0 -31Q-11 -28 -10 -15Q-5 -26 3 -31Q17 -28 22 -18Q23 -33 7 -34Q18 -40 27 -36Q18 -47 4 -36Q-5 -50 -15 -43Z",
        green,
        1,
        [...at],
      );
    }
    paint("M81 46L94 24V46ZM96 46V34L106 46Z", paper);
    paint("M79 47H109L103 51H85Z", ink);
  } else if (id === "bamboo") {
    paint(mist, green, 0.35);
    for (const [x, y, s] of [
      [26, 54, 0.87],
      [49, 58, 1.12],
      [69, 56, 0.76],
      [91, 55, 0.95],
    ]) {
      const at: [number, number, number] = [x, y, s];
      paint(
        "M0 0L-5 -45 -3 -46 3 0ZM-4 -26L12 -36 -2 -24ZM-3 -34L-17 -40 -4 -32Z",
        ink,
        0.95,
        at,
      );
      paint(
        "M-12 -37Q-22 -39 -25 -26ZM-9 -36Q-11 -29 -19 -25ZM6 -32Q17 -35 23 -27ZM8 -33Q19 -35 18 -18ZM-2 -19Q12 -18 14 -7ZM-2 -19Q-14 -21 -17 -8Z",
        green,
        0.96,
        at,
      );
    }
  } else if (id === "pavilion") {
    paint(mist, green, 0.35);
    pine(25, 56, 1.1);
    pine(97, 54, 0.87);
    paint(
      "M38 55V28H42V55ZM58 55V28H61V55ZM78 55V28H82V55ZM35 48H85V51H35Z",
      wood,
    );
    paint("M22 22Q45 30 60 6Q75 30 98 22L86 32H34ZM30 54H90L96 59H24Z", ink);
    paint("M42 32H48V40H42ZM72 32H78V40H72Z", "#c75f42");
  } else if (id === "village") {
    paint(mist, green, 0.4);
    for (const [x, y, s] of [
      [37, 40, 0.88],
      [82, 35, 0.92],
      [58, 49, 0.79],
    ]) {
      paint("M-15 0H-12V16H-15ZM12 0H15V16H12ZM-1 0H2V15H-1Z", wood, 0.96, [
        x,
        y,
        s,
      ]);
      house(x, y, s, "#bb8355");
    }
  } else if (id === "dunes") {
    paint("M0 49Q23 40 47 17Q74 39 120 49L106 55H18Z", sand);
    paint("M47 17Q44 41 14 51L85 49Z", "#b97445", 0.78);
    paint("M4 56Q66 50 91 29L119 55Q56 65 4 56Z", "#eac586");
    paint("M91 29Q76 48 44 56L108 54Z", wood, 0.5);
  } else if (id === "passTower") {
    paint(mist, sand, 0.58);
    paint("M3 55L41 37H80L116 52V58L76 47H44L4 60Z", wood);
    paint(
      "M34 54L42 21H79L87 55ZM39 22V13H47V17H56V13H65V17H74V13H82V22Z",
      sand,
    );
    paint(
      "M54 54V42A6 7 0 0 1 66 42V54ZM74 22H79L87 55H77ZM40 22H80V25H40Z",
      wood,
    );
  } else if (id === "birch") {
    paint("M4 55Q67 43 116 57L67 62Z", green, 0.5);
    for (const [x, y, s] of [
      [19, 57, 0.7],
      [40, 56, 1.1],
      [58, 58, 0.83],
      [78, 59, 1.16],
      [101, 54, 0.75],
    ]) {
      const at: [number, number, number] = [x, y, s];
      paint(
        "M-3 0L-3 -21 -12 -35 -3 -26 -1 -45 1 -26 12 -37 2 -22 3 0Z",
        ink,
        0.88,
        at,
      );
      paint("M-2 0L-1 -39 2 0Z", paper, 1, at);
      paint("M-3 -6H1V-4H-3ZM-1 -16H2V-14H-1ZM-3 -25H0V-23H-3Z", ink, 1, at);
      if (season !== 0)
        paint(
          "M-12 -29Q-20 -39 -8 -41Q1 -55 9 -42Q23 -39 10 -27Z",
          green,
          0.7,
          at,
        );
    }
  } else if (id === "cabin") {
    pine(23, 55, 1.3);
    pine(94, 54, 1.19);
    pine(106, 54, 0.73);
    paint("M38 56V34L59 17 80 34V56Z", wood);
    paint("M68 24V13H73V29ZM30 36L59 11 88 36H79L59 20 38 36Z", ink);
    paint("M43 39H51V47H43ZM66 39H74V47H66Z", sand);
    paint("M55 56V38H63V56Z", ink);
    if (!season)
      paint("M30 36L59 10 88 36L59 15ZM6 58Q43 50 116 57L74 62Z", "#ddebf2");
    paint("M70 12Q59 5 83 2Q69 6 70 12Z", ink, 0.5);
  }
  return layers;
}
