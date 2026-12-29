import { describe, expect, it } from "vitest";
import { buildCaption, feedbackKeyboard, parseFeedbackData } from "../../core/notify";

const alert = {
  matchId: "0b0f8f5e-7b1a-4c49-9b8f-5b6f3d2c1a00",
  kind: "price_drop" as const,
  title: "PH 3 amb. en Palermo",
  propertyType: "ph",
  zone: "Palermo",
  price: 170_000,
  currency: "USD",
  previousPrice: 180_000,
  rooms: 3,
  areaM2: 82,
  reason: "3 amb., luminoso y patio <wow>",
  url: "https://example.com/aviso/1",
  photo: "/mock/photos/ph-0.jpg",
  sourceCount: 2,
};

describe("notify", () => {
  it("builds an HTML caption with price, specs, reason and link", () => {
    const c = buildCaption(alert, "PH en Palermo");
    expect(c).toContain("📉 Bajó de precio");
    expect(c).toContain("<s>USD 180.000</s> → <b>USD 170.000</b>");
    expect(c).toContain("PH · 3 amb. · 82 m² · Palermo");
    expect(c).toContain("&lt;wow&gt;");
    expect(c).toContain("Publicado en 2 portales");
    expect(c.length).toBeLessThanOrEqual(1024);
  });

  it("round-trips feedback callback data within Telegram's 64-byte limit", () => {
    const kb = feedbackKeyboard(alert.matchId, "like");
    const [like, dislike] = kb.inline_keyboard[0]!;
    expect(like!.text).toBe("✅ Me gusta");
    expect(Buffer.byteLength(dislike!.callback_data)).toBeLessThanOrEqual(64);
    expect(parseFeedbackData(dislike!.callback_data)).toEqual({ matchId: alert.matchId, feedback: "dislike" });
    expect(parseFeedbackData("fb:bad:like")).toBeNull();
  });
});

import { publicPhotoUrl } from "../../core/media";

describe("photo URLs", () => {
  it("uses absolute URLs only when the app has a public https URL", () => {
    expect(publicPhotoUrl("/mock/photos/ph-0.jpg", "https://app.example")).toBe("https://app.example/mock/photos/ph-0.jpg");
    expect(publicPhotoUrl("/mock/photos/ph-0.jpg", "http://localhost:3000")).toBe("/mock/photos/ph-0.jpg");
    expect(publicPhotoUrl("https://cdn.example/x.jpg", "https://app.example")).toBe("https://cdn.example/x.jpg");
  });
});
