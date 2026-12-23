import { NextResponse } from "next/server";
import { concatHex, keccak256, verifyTypedData, type Hex } from "viem";
import { errorResponse, readJson } from "@/lib/http";
import { recordSchema } from "@/lib/schemas";
import { getSession, updateSession } from "@/lib/store";
import { toWalletTypedData } from "@/lib/typed-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await readJson(request, recordSchema);
    const session = await getSession(body.sessionId);
    if (!session) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }
    if (session.status === "recorded") {
      return NextResponse.json({ ok: true, session, idempotent: true, simulated: true });
    }

    let verified = false;
    if (body.signer) {
      const walletTyped = toWalletTypedData(session.payload.typedData);
      try {
        verified = await verifyTypedData({
          ...walletTyped,
          address: body.signer,
          signature: body.signature as Hex,
        } as unknown as Parameters<typeof verifyTypedData>[0]);
      } catch {
        verified = false;
      }
      if (!verified) {
        return NextResponse.json(
          { error: "Signature does not recover to the supplied signer for this HedgeOrder" },
          { status: 400 },
        );
      }
    }

    const txHash = keccak256(
      concatHex([session.payload.data, body.signature as Hex]),
    );
    const now = new Date().toISOString();
    const updated = await updateSession(session.id, {
      status: "recorded",
      signature: body.signature,
      txHash,
      signedAt: session.signedAt ?? now,
      recordedAt: now,
      demo: !verified,
    });

    return NextResponse.json({
      ok: true,
      session: updated,
      txHash,
      verified,
      simulated: true,
      note: "Execution is simulated on a testnet fork. No funds moved and no router broadcast occurred.",
    });
  } catch (error) {
    return errorResponse(error);
  }
}
