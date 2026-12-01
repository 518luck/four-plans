import type { Bucket } from "./api";

const bucketNames: Record<Bucket, string> = {
  today: "今天计划",
  three: "三天计划",
  week: "周计划",
  month: "月计划",
};

export default function PlanBucketTag({ bucket }: { bucket: Bucket }) {
  return <span className={`bucket-tag ${bucket}`}>{bucketNames[bucket]}</span>;
}
