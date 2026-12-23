import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";

export async function readJson<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new InputError("Request body must be valid JSON");
  }
  return schema.parse(body);
}

export class InputError extends Error {}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Invalid request",
        issues: error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
      { status: 400 },
    );
  }
  if (error instanceof InputError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  const message = error instanceof Error ? error.message : "Unexpected server error";
  const status = /invalid evm address|invalid address/i.test(message) ? 400 : 500;
  if (status === 500) {
    console.error("[hedgecopilot] api error:", error);
  }
  return NextResponse.json({ error: message }, { status });
}
