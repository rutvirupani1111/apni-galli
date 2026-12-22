import { Lost } from "@/components/lane/Lost";

// A shop that does not exist, or a page the shop does not have.
export default function LaneNotFound() {
  return <Lost line="There is no shop at this address, or the shop does not have this page. Please check the spelling of the link." />;
}
