import { Lost } from "@/components/lane/Lost";

// A lane that does not exist, or a building or cover that is not on this lane.
export default function LaneNotFound() {
  return <Lost title="Yeh galli nahi mili" line="Is naam ki galli nahi hai, ya yeh makaan is galli mein nahi hai. Spelling ek baar dekh lo, ya Galli wall se dhundo." />;
}
