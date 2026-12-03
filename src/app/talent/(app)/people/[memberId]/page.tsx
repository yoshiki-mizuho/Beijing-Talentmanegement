import Link from "next/link";
import { getSkillProfile } from "@/modules/explore/application/explore-service";
import { RecentLevelUps } from "@/modules/explore/presentation/recent-level-ups";
import { SkillHistory } from "@/modules/explore/presentation/skill-history";
import { SkillProfileHeader } from "@/modules/explore/presentation/skill-profile-header";
import { ProfileCards } from "@/modules/explore/presentation/profile-cards";
import { ProfileBadges } from "@/modules/explore/presentation/profile-badges";
import { requireAuthenticatedMember } from "@/server/auth/authorization";
import { getCareerForActor } from "@/modules/career/application/career-service";
import { CareerPanel } from "@/modules/career/presentation/career-panel";
import { ProfileTabs } from "@/modules/career/presentation/profile-tabs";
import { getMemberScope, memberIsInScope } from "@/modules/members/application/member-scope";
import { canAccessProposalSheet } from "@/modules/proposal-sheet/domain/proposal-sheet-access";

export const dynamic = "force-dynamic";

export default async function SkillProfilePage({
  params,
  searchParams
}: {
  params: Promise<{ memberId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await requireAuthenticatedMember();
  const { memberId } = await params;
  const { role, memberId: viewerMemberId } = session.user;
  const profile = await getSkillProfile(
    { role, memberId: viewerMemberId },
    memberId
  );
  const career = await getCareerForActor(
    { role, memberId: viewerMemberId },
    memberId
  );
  const { tab } = await searchParams;

  if (!profile) {
    return (
      <div className="grid min-h-[55vh] place-items-center">
        <h1 className="text-lg font-bold">このページは非公開です</h1>
      </div>
    );
  }

  const targetIsInScope = role === "MANAGER" &&
    memberIsInScope(await getMemberScope(role, viewerMemberId), memberId);
  const showProposalLink = canAccessProposalSheet({ role, targetIsInScope });

  return (
    <div className="-mx-4 -mt-6 space-y-6 sm:-mx-6">
      <SkillProfileHeader profile={profile} isOwner={memberId === session.user.memberId} />
      <div className="mx-auto max-w-6xl space-y-5 px-4 sm:px-6">
        {showProposalLink ? (
          <div className="flex justify-end">
            <Link
              href={`/talent/proposal-sheets/${memberId}`}
              className="inline-flex min-h-11 items-center rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm font-semibold text-[var(--foreground)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
              提案用シート
            </Link>
          </div>
        ) : null}
        {career ? (
          <ProfileTabs memberId={memberId} activeTab={tab} />
        ) : null}
        {career && tab === "career" ? (
          <CareerPanel
            memberId={memberId}
            histories={career.projectHistories}
            certifications={career.certifications}
            itCareerStartMonth={career.itCareerStartMonth}
            skillSheetNote={career.skillSheetNote}
          />
        ) : (
          <>
            <ProfileCards profile={profile} isOwner={memberId === session.user.memberId} />
            <ProfileBadges profile={profile} isOwner={memberId === session.user.memberId} />
            <RecentLevelUps items={profile.recent} />
            <SkillHistory name={profile.name} snapshots={profile.snapshots} />
          </>
        )}
      </div>
    </div>
  );
}
