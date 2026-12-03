import { expect, test } from "@playwright/test";

import { createE2eTestData } from "./fixtures/test-data";
import { login } from "./helpers/auth";

test("スマホ幅のメンバー詳細でも提案用シートとスキルのリンクに名前がある", async ({ page }) => {
  const data = createE2eTestData();
  try {
    const node = await data.createDepartment("モバイル詳細テスト部署");
    const manager = await data.createMember({ label: "モバイル詳細上司", nodeId: node.id, role: "MANAGER" });
    const member = await data.createMember({ label: "モバイル詳細担当", nodeId: node.id, leaderMemberId: manager.member.id });

    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, manager.credential);
    await page.goto("/talent/members");
    await page.getByRole("button", { name: `${member.displayName}の詳細を開く`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: `${member.displayName}の詳細`, exact: true });

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(dialog.getByRole("link", { name: "提案用シート", exact: true }))
        .toHaveAttribute("href", `/talent/proposal-sheets/${member.member.id}`);
      await expect(dialog.getByRole("link", { name: "スキルを見る", exact: true }))
        .toHaveAttribute("href", `/talent/people/${member.member.id}`);
    }
    await dialog.getByRole("link", { name: "提案用シート", exact: true }).click();
    await expect(page.getByRole("heading", { name: "提案用スキルシート", level: 1 })).toBeVisible();
  } finally {
    await data.cleanup();
  }
});
