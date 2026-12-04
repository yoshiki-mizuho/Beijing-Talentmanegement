import { expect, test } from "@playwright/test";

import { createE2eTestData } from "./fixtures/test-data";
import { openLoggedInContext } from "./helpers/auth";

test("候補者プロフィールから提案用シートへ進めるのは管理者と担当マネージャーだけ", async ({ browser }) => {
  test.setTimeout(90_000);
  const data = createE2eTestData();
  const sessions: Awaited<ReturnType<typeof openLoggedInContext>>[] = [];
  try {
    const team = await data.createDepartment("提案リンク担当部署");
    const other = await data.createDepartment("提案リンク担当外部署");
    const manager = await data.createMember({ label: "提案リンク上司", nodeId: team.id, role: "MANAGER" });
    const target = await data.createMember({ label: "提案リンク候補", nodeId: team.id, leaderMemberId: manager.member.id });
    const outside = await data.createMember({ label: "提案リンク担当外", nodeId: other.id, role: "MANAGER" });
    const admin = await data.createMember({ label: "提案リンク管理者", nodeId: other.id, role: "ADMIN" });
    const { skill } = await data.createSkill("提案リンク候補スキル");
    await data.createMemberSkill({ memberId: target.member.id, skillId: skill.id, level: 3, approvedByMemberId: manager.member.id });

    const open = async (actor: typeof manager) => {
      const session = await openLoggedInContext(browser, actor.credential);
      sessions.push(session);
      return session.page;
    };
    const page = await open(manager);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/talent/explore");
    const search = page.getByRole("region", { name: "人を探す" });
    await search.getByRole("combobox", { name: "探すスキル" }).fill(skill.name);
    await search.getByRole("option", { name: skill.name, exact: true }).click();
    await search.getByRole("link", { name: new RegExp(target.displayName) }).click();
    const profileUrl = `/talent/people/${target.member.id}`;
    const proposalUrl = `/talent/proposal-sheets/${target.member.id}`;
    const link = { name: "提案用シート", exact: true };
    await expect(page.getByRole("link", link)).toBeVisible();
    await page.getByRole("link", { name: "経歴・資格", exact: true }).click();
    await expect(page.getByRole("link", link)).toHaveAttribute("href", proposalUrl);
    await page.getByRole("link", link).click();
    await expect(page.getByRole("heading", { name: "提案用スキルシート", level: 1 })).toBeVisible();

    for (const actor of [admin, outside, target]) {
      const viewer = await open(actor);
      await viewer.goto(profileUrl);
      await expect(viewer.getByRole("heading", { level: 1 })).toContainText(target.displayName);
      await expect(viewer.getByRole("link", link)).toHaveCount(actor === admin ? 1 : 0);
    }
  } finally {
    for (const session of sessions) await session.context.close();
    await data.cleanup();
  }
});
