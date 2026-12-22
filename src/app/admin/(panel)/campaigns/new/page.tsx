import Link from "next/link";
import { canSend } from "@/lib/marketing/campaigns";
import { siteUrl } from "@/lib/core/site";
import { SEGMENT_PRESETS } from "@/lib/marketing/segmentRules";
import { pageGuard } from "../../guard";
import { CampaignEditor } from "../CampaignEditor";
import { editorData } from "../shared";

export const metadata = { title: "New broadcast" };

export default async function NewCampaign() {
  const me = await pageGuard("customers");
  const { choices, coupons, minSchedule } = await editorData();
  return (
    <div className="grid max-w-6xl gap-5">
      <div>
        <Link href="/admin/campaigns" className="text-sm text-ink-soft hover:underline">← Broadcasts</Link>
        <h1 className="page-title">New broadcast</h1>
      </div>
      <CampaignEditor
        initial={{ name: "", channel: "WHATSAPP", segment: structuredClone(SEGMENT_PRESETS[0]!.segment), message: "", couponCode: "", link: "", status: "DRAFT", scheduledAt: "" }}
        choices={choices}
        coupons={coupons}
        canSend={canSend(me.role)}
        siteUrl={siteUrl()}
        minSchedule={minSchedule}
      />
    </div>
  );
}
