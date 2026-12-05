import { strict as assert } from "node:assert";
import { db } from "@/lib/db";
import { getCommunityOverview, getBulletinThread, listBulletinThreads } from "@/server/services/bulletin.service";

const kennel = (id: string) => ({ id, name: id, slug: id, userId: null, user: null });
const category = { slug: "general", name: "General", topicCreationPolicy: "MEMBERS", replyPolicy: "MEMBERS" };
const thread = {
  id: "topic", title: "Topic", sourceType: "PLAYER", status: "OPEN", pinned: false,
  createdAtEpoch: 1, lastActivityEpoch: 1, category, kennel: kennel("positive"),
  posts: [{ id: "first", body: "Hello", createdAtEpoch: 1 }], _count: { posts: 3 },
};
const detail = {
  ...thread, linkedDogId: null, linkedShowId: null, linkedLitterId: null, linkedResultId: null, linkedListingId: null,
  posts: ["positive", "zero", "missing", "zero"].map((id, index) => ({
    id: `post-${index}`, body: "Post", sourceType: "PLAYER", moderationStatus: "VISIBLE",
    moderationReason: null, createdAt: new Date(0), createdAtEpoch: 1, kennel: kennel(id),
  })),
};

async function main() {
  const categoryDelegate = db.bulletinCategory as unknown as { findMany: unknown };
  const threadDelegate = db.bulletinThread as unknown as { findMany: unknown; findFirst: unknown };
  const entryDelegate = db.kennelPrestigeLeaderboardEntry as unknown as { findMany: unknown };
  const originals = [categoryDelegate.findMany, threadDelegate.findMany, threadDelegate.findFirst, entryDelegate.findMany];
  const calls: string[][] = [];
  try {
    categoryDelegate.findMany = async () => [{ ...category, id: "category", description: null, sortOrder: 0, isActive: true, _count: { threads: 1 }, threads: [thread] }];
    threadDelegate.findMany = async () => [thread];
    threadDelegate.findFirst = async () => detail;
    entryDelegate.findMany = async (query: { where: { kennelId: { in: string[] } } }) => {
      calls.push(query.where.kennelId.in);
      return [
        { kennelId: "positive", prestigeScore: 300, tierLabel: "Established Kennel" },
        { kennelId: "zero", prestigeScore: 0, tierLabel: "New Kennel" },
      ].filter((row) => query.where.kennelId.in.includes(row.kennelId));
    };
    const overview = await getCommunityOverview({ recentTopicTake: 8 });
    assert.deepEqual(overview.recentTopics[0].badges, { prestigeScore: 300, prestigeRank: "Established Kennel" });
    assert.deepEqual(overview.categories[0].latestThread?.badges, overview.recentTopics[0].badges);
    assert.deepEqual(calls[0], ["positive"], "overview deduplicates category and recent authors");
    const categoryThreads = await listBulletinThreads({ categorySlug: "general" });
    assert.deepEqual(categoryThreads[0].badges, overview.recentTopics[0].badges);
    const topic = await getBulletinThread("topic");
    assert.ok(topic);
    assert.deepEqual(calls[2], ["positive", "zero", "missing"], "topic and replies share one deduplicated lookup");
    assert.deepEqual(topic.posts.map((post) => post.badges), [
      { prestigeScore: 300, prestigeRank: "Established Kennel" },
      { prestigeScore: 0, prestigeRank: "New Kennel" }, null,
      { prestigeScore: 0, prestigeRank: "New Kennel" },
    ]);
    assert.equal(calls.length, 3);
    console.log("Community published prestige checks passed.");
  } finally {
    [categoryDelegate.findMany, threadDelegate.findMany, threadDelegate.findFirst, entryDelegate.findMany] = originals;
    await db.$disconnect();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
