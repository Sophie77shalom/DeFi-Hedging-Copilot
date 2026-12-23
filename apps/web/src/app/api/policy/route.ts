import { NextResponse } from "next/server";
import type { Address } from "viem";
import { DEFAULT_POLICY } from "@hedgecopilot/core";
import { errorResponse, readJson } from "@/lib/http";
import { policySchema } from "@/lib/schemas";
import { getPolicy, savePolicy, storageMode } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const policy = await getPolicy();
  return NextResponse.json({
    policy,
    defaults: DEFAULT_POLICY,
    storage: storageMode(),
  });
}

export async function PUT(request: Request) {
  try {
    const body = await readJson(request, policySchema);
    if (body.minExpiryDays > body.maxExpiryDays) {
      return NextResponse.json(
        { error: "minExpiryDays cannot exceed maxExpiryDays" },
        { status: 400 },
      );
    }
    const policy = await savePolicy({
      ...body,
      allowedTargets: body.allowedTargets?.map((value) => value as Address),
    });
    return NextResponse.json({ ok: true, policy, storage: storageMode() });
  } catch (error) {
    return errorResponse(error);
  }
}
