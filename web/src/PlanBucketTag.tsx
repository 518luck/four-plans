import { Badge } from "@/components/ui/badge";
import { cn } from "cn";
import { PLAN_BUCKETS, type Bucket } from "../../shared/contracts";
import "./plan-bucket-tag.css";

export default function PlanBucketTag({ bucket }: { bucket: Bucket }) {
  return (
    <Badge variant="outline" className={cn("bucket-tag", bucket)}>
      {PLAN_BUCKETS[bucket].name}
    </Badge>
  );
}
