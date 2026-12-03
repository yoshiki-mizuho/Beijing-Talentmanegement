import { expect, test, type Page } from "@playwright/test";
import { createE2eTestData, E2E_TENANT_ID } from "./fixtures/test-data";
import { openLoggedInContext } from "./helpers/auth";
import { runAiJobsOnce } from "./helpers/ai-jobs";

const approvals = "/talent/skill-approvals";
const requestRow = (page: Page, applicant: string, skill: string) =>
  page.getByRole("listitem", { name: `${applicant} / ${skill}の承認` });
const putFake = async (kind: "users" | "nodes", record: object) => {
  const response = await fetch(`http://127.0.0.1:50052/__fake/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tenantId: E2E_TENANT_ID, [kind === "users" ? "user" : "node"]: record })
  });
  expect(response.ok).toBe(true);
};

for (const movement of ["メンバーの部署異動", "同じ部署の担当交代"] as const) {
  test(`${movement}後、新しい担当者が承認待ちの申請を引き継げる`, async ({ browser }) => {
    test.setTimeout(150_000);
    const data = createE2eTestData();
    const sessions: Awaited<ReturnType<typeof openLoggedInContext>>[] = [];
    const open = async (account: Awaited<ReturnType<typeof data.createMember>>) => {
      const session = await openLoggedInContext(browser, account.credential);
      sessions.push(session);
      return session.page;
    };

    try {
      const source = await data.createDepartment("旧担当部署");
      const destination = await data.createDepartment("新担当部署");
      const oldManager = await data.createMember({ label: "旧担当", nodeId: source.id, role: "MANAGER" });
      const newManager = await data.createMember({ label: "新担当", nodeId: destination.id, role: "MANAGER" });
      const applicant = await data.createMember({ label: "引継ぎ申請者", nodeId: source.id });
      const { skill: base } = await data.createSkill("保有スキル");
      const { skill } = await data.createSkill("引継ぎ対象スキル");
      await data.createMemberSkill({ memberId: applicant.member.id, skillId: base.id, level: 2, approvedByMemberId: oldManager.member.id });

      const memberPage = await open(applicant);
      const oldPage = await open(oldManager);
      const newPage = await open(newManager);
      const oldRow = requestRow(oldPage, applicant.displayName, skill.name);
      const newRow = requestRow(newPage, applicant.displayName, skill.name);
      await memberPage.goto("/talent/my/skills");
      await memberPage.getByRole("group", { name: `${skill.name}のレベル`, exact: true }).getByRole("button", { name: "Lv1", exact: true }).click();
      await memberPage.getByRole("button", { name: "1件を申請", exact: true }).click();
      await expect(memberPage.getByText("1件のスキルを申請しました。マネージャーの承認をお待ちください。")).toBeVisible();

      const notificationText = `${applicant.displayName}さん: ${skill.name} Lv1 の申請が届きました。`;
      await oldPage.goto("/talent/notifications?view=unread");
      await expect(oldPage.getByText(notificationText, { exact: true })).toBeVisible();
      await oldPage.goto(approvals);
      await expect(oldRow).toBeVisible();
      await newPage.goto(approvals);
      await expect(newPage).toHaveURL(/skill-approvals/);
      await expect(newRow).toHaveCount(0);

      // A repeat job run must not duplicate the ordinary submission notification.
      await runAiJobsOnce();
      await oldPage.reload();
      await expect(oldRow).toBeVisible();
      if (movement === "メンバーの部署異動") {
        await putFake("users", {
          id: applicant.credential.platformUserId, name: applicant.displayName,
          email: applicant.email, role: "MEMBER", status: "ACTIVE", organizationNodeId: destination.id
        });
      } else {
        await putFake("nodes", {
          ...source, levelNumber: 1, levelName: "E2E", leaderUserIds: [newManager.credential.platformUserId]
        });
      }

      await runAiJobsOnce();
      await runAiJobsOnce();
      await newPage.goto("/talent/notifications?view=unread");
      const handover = newPage.getByRole("main").locator("form").filter({
        has: newPage.getByText(`${applicant.displayName}さん: 承認待ちのスキル申請が1件あります。`, { exact: true })
      });
      await expect(handover).toHaveCount(1);
      await expect(handover.getByText("スキル申請の承認引き継ぎ", { exact: true })).toBeVisible();

      await oldPage.goto("/talent/notifications?view=unread");
      await expect(oldPage.getByText(notificationText, { exact: true })).toHaveCount(0);
      await oldPage.goto("/talent/notifications");
      await expect(oldPage.getByText(notificationText, { exact: true })).toBeVisible();

      await handover.getByRole("button", { name: "確認", exact: true }).click();
      await expect(newPage).toHaveURL(/skill-approvals/);
      await expect.poll(async () => {
        await newPage.goto(approvals);
        return newRow.count();
      }, { timeout: 75_000, intervals: [250, 1000, 2000, 3000] }).toBe(1);
      await oldPage.goto(approvals);
      await expect(oldRow).toHaveCount(0);

      await runAiJobsOnce();
      await newPage.goto("/talent/notifications?view=unread");
      await expect(handover).toHaveCount(0);
      await newPage.goto("/talent/notifications");
      await expect(handover).toHaveCount(1);
      await newPage.goto(approvals);
      await newRow.getByRole("button", { name: `${applicant.displayName}の${skill.name}を承認`, exact: true }).click();
      await expect(newPage.getByText("スキル申請を承認しました。")).toBeVisible();
      await expect(newRow).toHaveCount(0);
      await memberPage.goto("/talent/my/skills?tab=history");
      await expect(memberPage.getByRole("group", { name: `${skill.name}の申請履歴` }).first()).toContainText("承認済み");
    } finally {
      await Promise.all(sessions.map(({ context }) => context.close()));
      await data.cleanup();
    }
  });
}
