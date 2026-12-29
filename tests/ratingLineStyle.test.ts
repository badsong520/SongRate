import { describe, expect, it } from "vitest";
import { resolveRatingView } from "../src/shared/ratingStyle.js";
import { DEFAULT_SETTINGS } from "../src/shared/types.js";
import { buildOverlayUrl } from "../src/shared/overlayUrl.js";
import { normalizeRatingIndicator, normalizeRatingStyle, ratingLuminance } from "../src/shared/ratingStyle.js";
import { mergeSettings } from "../src/server/settingsStore.js";
import { t } from "../src/web/shared/i18n.js";
import { createElement, type ReactElement } from "react";
import { LineRating, LINE_SPRING } from "../src/web/overlay/LineRating";
import { RatingMorph, ratingCardHeight } from "../src/web/overlay/RatingMorph";

describe("minimal line rating styles", () => {
  it("keeps the rating card as the default", () => {
    expect(DEFAULT_SETTINGS.overlay.ratingStyle).toBe("line-bare");
    expect(DEFAULT_SETTINGS.overlay.ratingIndicator).toBe("dot");
    expect(DEFAULT_SETTINGS.overlay.ratingLineShowMeta).toBe(true);
  });

  it("loads legacy settings without the new fields as the card style", () => {
    const legacy = structuredClone(DEFAULT_SETTINGS) as unknown as { overlay: Record<string, unknown> };
    delete legacy.overlay.ratingStyle;
    delete legacy.overlay.ratingIndicator;
    delete legacy.overlay.ratingLineShowMeta;
    const merged = mergeSettings(legacy as unknown as typeof DEFAULT_SETTINGS, {});
    expect(merged.overlay.ratingStyle).toBe("card");
    expect(merged.overlay.ratingIndicator).toBe("dot");
    expect(merged.overlay.ratingLineShowMeta).toBe(true);
  });

  it("stores valid line styles and rejects unknown values", () => {
    const bare = mergeSettings(DEFAULT_SETTINGS, {
      overlay: { ratingStyle: "line-bare", ratingIndicator: "rocket", ratingLineShowMeta: false },
    });
    expect(bare.overlay.ratingStyle).toBe("line-bare");
    expect(bare.overlay.ratingIndicator).toBe("rocket");
    expect(bare.overlay.ratingLineShowMeta).toBe(false);

    const glass = mergeSettings(bare, { overlay: { ratingStyle: "line-glass" } });
    expect(glass.overlay.ratingStyle).toBe("line-glass");
    expect(glass.overlay.ratingIndicator).toBe("rocket");
    expect(glass.overlay.ratingLineShowMeta).toBe(false);

    const bad = mergeSettings(glass, { overlay: { ratingStyle: "sparkles", ratingIndicator: "plane", ratingLineShowMeta: "no" } });
    expect(bad.overlay.ratingStyle).toBe("line-glass");
    expect(bad.overlay.ratingIndicator).toBe("rocket");
    expect(bad.overlay.ratingLineShowMeta).toBe(false);

    const unrelated = mergeSettings(glass, { overlay: { showCover: false } });
    expect(unrelated.overlay.ratingStyle).toBe("line-glass");
  });

  it("normalizes aliases", () => {
    expect(normalizeRatingStyle("glass")).toBe("line-glass");
    expect(normalizeRatingStyle(null)).toBe("card");
    expect(normalizeRatingIndicator("Rocket")).toBe("rocket");
    expect(normalizeRatingIndicator(undefined)).toBe("dot");
  });

  it("writes the style into the overlay URL", () => {
    const settings = mergeSettings(DEFAULT_SETTINGS, {
      overlay: { ratingStyle: "line-glass", ratingIndicator: "rocket", ratingLineShowMeta: false },
    });
    const url = buildOverlayUrl(settings.overlay);
    expect(url).toContain("ratingStyle=line-glass");
    expect(url).toContain("ratingIndicator=rocket");
    expect(url).toContain("ratingLineMeta=false");
    expect(buildOverlayUrl(DEFAULT_SETTINGS.overlay)).toContain("ratingStyle=line-bare");
  });

  it("follows the 0→10 luminance curve without going pitch black", () => {
    expect(ratingLuminance(0)).toBe(0);
    expect(ratingLuminance(10)).toBe(1);
    expect(ratingLuminance(5)).toBeCloseTo(Math.pow(0.5, 1.25), 6);
    expect(ratingLuminance(12)).toBe(1);
    expect(0.42 + 0.58 * ratingLuminance(0)).toBeCloseTo(0.42, 6);
  });

  it("has bilingual dashboard labels", () => {
    expect(t("zh").ratingStyleLineBare).toBe("纯净浮光线（款式 A）");
    expect(t("zh").ratingStyleLineGlass).toBe("玻璃微胶囊（款式 B）");
    expect(t("en").ratingIndicatorRocket).toContain("rocket");
    expect(t("zh").ratingStyle).toBe("卡片内得分展示");
    expect(t("en").ratingStyle).toBe("Score display in card");
    expect(t("zh").ratingStyleCurve).toBe("得分密度曲线");
    expect(t("en").ratingStyleOff).toBe("Hidden");
  });
});

describe("single-line indicator inside the original rating card", () => {
  it("renders both line styles inside the rating card", () => {
    for (const variant of ["line-bare", "line-glass"] as const) {
      for (const indicator of ["dot", "rocket"] as const) {
        const children = [
          createElement("span", { key: "title", className: "test-title" }, "夜航星"),
          createElement(LineRating, {
            key: "line",
            variant,
            indicator,
            showMeta: false,
            average: 9,
            votes: 1,
            sessionKey: "s1",
            votesLabel: "票",
          }),
        ];
        const card = RatingMorph({
          expanded: true,
          phase: "rating",
          urgent: false,
          distributionMode: "curve",
          ratingStyle: variant,
          children,
        }) as ReactElement<{ shellClassName: string; fixedHeight: number; children: unknown }>;
        expect(card.props.shellClassName).toContain("rating-card mode-line");
        expect(card.props.fixedHeight).toBe(ratingCardHeight("curve", variant));
        expect(card.props.children).toBe(children);
      }
    }
  });

  it("keeps original card heights and shrinks the card for the line", () => {
    expect(ratingCardHeight("curve")).toBe(170);
    expect(ratingCardHeight("off", "card")).toBe(112);
    for (const style of ["line-bare", "line-glass"] as const) {
      expect(ratingCardHeight("curve", style)).toBeLessThan(170);
      expect(ratingCardHeight("off", style)).toBe(ratingCardHeight("curve", style));
    }
  });
});

describe("standalone and card-embedded rating layouts", () => {
  it("defaults to the card and persists standalone layouts independently", () => {
    expect(DEFAULT_SETTINGS.overlay.ratingLayout).toBe("card");
    const embedded = mergeSettings(DEFAULT_SETTINGS, {
      overlay: { ratingStyle: "line-glass", ratingIndicator: "rocket" },
    });
    expect(embedded.overlay.ratingLayout).toBe("card");
    for (const ratingLayout of ["standalone-bare", "standalone-glass"] as const) {
      const standalone = mergeSettings(embedded, { overlay: { ratingLayout, ratingLineShowMeta: false } });
      expect(standalone.overlay.ratingLayout).toBe(ratingLayout);
      expect(standalone.overlay.ratingStyle).toBe("line-glass");
      const back = mergeSettings(standalone, { overlay: { ratingLayout: "card" } });
      expect(back.overlay.ratingLayout).toBe("card");
      expect(back.overlay.ratingStyle).toBe("line-glass");
    }
    const invalid = mergeSettings(
      mergeSettings(embedded, { overlay: { ratingLayout: "standalone-glass" } }),
      { overlay: { ratingLayout: "unknown" } },
    );
    expect(invalid.overlay.ratingLayout).toBe("standalone-glass");
  });

  it("resolves card-embedded and standalone URL parameters", () => {
    const settings = mergeSettings(DEFAULT_SETTINGS, {
      overlay: { ratingLayout: "standalone-glass", ratingStyle: "line-bare", ratingLineShowMeta: false },
    });
    const generated = new URL(buildOverlayUrl(settings.overlay)).searchParams;
    expect(generated.get("ratingLayout")).toBe("standalone-glass");
    expect(resolveRatingView(generated, DEFAULT_SETTINGS.overlay)).toEqual({
      layout: "standalone-glass",
      cardStyle: "line-bare",
      indicator: "dot",
      showMeta: false,
    });
    expect(
      resolveRatingView(
        new URLSearchParams("ratingLayout=card&ratingStyle=line-glass&ratingIndicator=rocket"),
        settings.overlay,
      ),
    ).toMatchObject({ layout: "card", cardStyle: "line-glass", indicator: "rocket" });
    expect(
      resolveRatingView(new URLSearchParams("ratingStyle=standalone-bare&ratingLineMeta=true"), settings.overlay),
    ).toMatchObject({ layout: "standalone-bare", showMeta: true });
    expect(resolveRatingView(new URLSearchParams("ratingLayout=bad"), settings.overlay).layout).toBe("standalone-glass");
  });

  it("uses a slower critically damped spring", () => {
    expect(LINE_SPRING).toEqual({ mass: 1, stiffness: 36, damping: 12 });
    expect(LINE_SPRING.damping / (2 * Math.sqrt(LINE_SPRING.stiffness * LINE_SPRING.mass))).toBe(1);
  });

  it("has bilingual labels for both layouts", () => {
    expect(t("zh").ratingLayoutCard).toBe("评分卡片");
    expect(t("en").ratingLayoutCard).toBe("Rating card");
    expect(t("zh").ratingLayoutBare).toContain("独立");
    expect(t("en").ratingLayoutGlass).toContain("Standalone");
    expect(t("zh").ratingLineShowMeta).toBe("显示分值与票数");
  });
});
