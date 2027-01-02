import { PeerError } from "../lib/peerError";
import { expect, describe, it } from "@jest/globals";

describe("PeerError", () => {
	it("preserves message, name and stack from an Error instance", () => {
		const original = new Error("Failed to set remote description");
		const peerError = new PeerError("webrtc", original);

		expect(peerError.message).toBe("Failed to set remote description");
		expect(peerError.name).toBe(original.name);
		expect(peerError.stack).toBe(original.stack);
		expect(peerError.type).toBe("webrtc");
		expect(peerError).toBeInstanceOf(Error);
	});

	it("copies enumerable custom properties from an Error instance", () => {
		const original = new Error("boom") as Error & { code?: string };
		original.code = "E_BOOM";
		const peerError = new PeerError(
			"network",
			original,
		) as PeerError<"network"> & { code?: string };

		expect(peerError.message).toBe("boom");
		expect(peerError.code).toBe("E_BOOM");
	});

	it("keeps the string message path unchanged", () => {
		const peerError = new PeerError("server-error", "something failed");

		expect(peerError.message).toBe("something failed");
		expect(peerError.type).toBe("server-error");
	});
});
