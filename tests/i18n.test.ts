import { describe, expect, it } from "vitest";
import { htmlLang, parseLanguage, resolveLanguage } from "../src/shared/language.js";
import { dictionariesMatch, localizeReason, localizeStatus, t } from "../src/web/shared/i18n.js";

describe("bilingual copy", () => {
  it("keeps Chinese and English dictionaries aligned", () => {
    expect(dictionariesMatch()).toBe(true);
    expect(t("zh").showDistribution).toBe("显示得分密度曲线");
    expect(t("en").showDistribution).toBe("Show score density curve");
    expect(t("zh").resetModulePositions).toBe("重置各模块位置");
    expect(t("en").resetModulePositions).toBe("Reset module positions");
    expect(t("zh").backdropMoonlit).toBe("月夜剪影");
    expect(t("en").backdropMoonlit).toBe("Moonlit Silhouette");
    expect(t("zh").backdropOcean).toBe("深海月夜");
    expect(t("en").copySessionRanking).toBe("Copy Session Ranking");
    expect(t("zh").clearSessionRanking).toBe("清空本场榜单");
  });

  it("resolves overlay language query values", () => {
    expect(parseLanguage("en")).toBe("en");
    expect(parseLanguage("zh-CN")).toBe("zh");
    expect(resolveLanguage("en", "zh")).toBe("en");
    expect(resolveLanguage("zh", "en")).toBe("zh");
    expect(resolveLanguage(null, "en")).toBe("en");
    expect(htmlLang("en")).toBe("en");
    expect(htmlLang("zh")).toBe("zh-CN");
  });

  it("localizes idle status and rejected score reasons", () => {
    expect(localizeStatus("Idle", "zh")).toBe("空闲");
    expect(localizeStatus("Idle", "en")).toBe("Idle");
    expect(localizeStatus("Waiting for music player", "zh")).toBe("自动侦听中");
    expect(localizeStatus("Waiting for music player", "en")).toBe("Waiting for music player");
    expect(localizeReason("no-active-rating", t("zh"))).toBe("当前没有评分窗口");
    expect(localizeReason("no-active-rating", t("en"))).toBe("No rating window");
  });
});
