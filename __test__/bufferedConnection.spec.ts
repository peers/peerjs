/** @jest-environment node */

import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { pack, type Packable } from "peerjs-js-binarypack";
import { BinaryPack } from "../lib/dataconnection/BufferedConnection/BinaryPack";
import { Json } from "../lib/dataconnection/BufferedConnection/Json";
import { Negotiator } from "../lib/negotiator";

describe.each([
	{ name: "BinaryPack", Connection: BinaryPack, encode: pack },
	{
		name: "Json",
		Connection: Json,
		encode: (data: Packable) => new TextEncoder().encode(JSON.stringify(data)),
	},
])("$name data connection", ({ Connection, encode }) => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	const setupConnection = () => {
		jest
			.spyOn(Negotiator.prototype, "startConnection")
			.mockImplementation(() => {});
		const addEventListener =
			jest.fn<
				(type: string, listener: (event: MessageEvent) => void) => void
			>();
		const channel = { addEventListener } as unknown as RTCDataChannel;
		const connection = new Connection("remote", null, {});
		const onData = jest.fn();
		connection.on("data", onData);
		connection._initializeDataChannel(channel);
		channel.onopen(new Event("open"));

		const receive = async (payload: Packable) => {
			const [, onMessage] = addEventListener.mock.calls[0];
			onMessage(new MessageEvent("message", { data: await encode(payload) }));
		};

		return { connection, onData, receive };
	};

	it.each([null, false, 0, ""])("delivers %p as user data", async (payload) => {
		const { onData, receive } = setupConnection();

		await receive(payload);

		expect(onData).toHaveBeenCalledTimes(1);
		expect(onData).toHaveBeenCalledWith(payload);
	});

	it("handles a close control message without emitting data", async () => {
		const { connection, onData, receive } = setupConnection();
		const onClose = jest.fn();
		connection.on("close", onClose);

		await receive({ __peerData: { type: "close" } });

		expect(onClose).toHaveBeenCalledTimes(1);
		expect(onData).not.toHaveBeenCalled();
	});
});
