import "./setup";
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	jest,
} from "@jest/globals";
import { Server } from "mock-socket";
import { ServerMessageType, SocketEventType } from "../lib/enums";
import { Socket } from "../lib/socket";
import { version } from "../lib/version";

describe("Socket", () => {
	const offer = { type: ServerMessageType.Offer, dst: "remote" };
	const candidate = { type: ServerMessageType.Candidate, dst: "remote" };
	let socket: Socket;
	let server: Server;

	beforeEach(() => {
		jest.useFakeTimers();
		server = new Server(
			`ws://localhost:8080/peerjs?key=peerjs&id=local&token=testToken&version=${version}`,
		);
		socket = new Socket(false, "localhost", 8080, "/", "peerjs");
	});

	afterEach(() => {
		socket.close();
		server.stop();
		jest.clearAllTimers();
		jest.useRealTimers();
		jest.restoreAllMocks();
	});

	it("sends queued signaling messages once in order when the WebSocket opens", () => {
		const send = jest.spyOn(WebSocket.prototype, "send");
		socket.start("local", "testToken");
		socket.send(offer);
		socket.send(candidate);

		expect(send).not.toHaveBeenCalled();

		jest.advanceTimersToNextTimer();

		expect(send.mock.calls).toEqual([
			[JSON.stringify(offer)],
			[JSON.stringify(candidate)],
		]);
	});

	it("discards queued messages when closed before the WebSocket opens", () => {
		const send = jest.spyOn(WebSocket.prototype, "send");
		socket.start("local", "testToken");
		socket.send(offer);
		socket.close();
		socket.start("local", "testToken");
		socket.send(candidate);

		jest.advanceTimersToNextTimer();

		expect(send.mock.calls).toEqual([[JSON.stringify(candidate)]]);
	});

	it("rejects a message without a type while connecting", () => {
		const onError = jest.fn();
		const send = jest.spyOn(WebSocket.prototype, "send");
		socket.on(SocketEventType.Error, onError);
		socket.start("local", "testToken");
		socket.send({ dst: "remote" });

		expect(onError).toHaveBeenCalledWith("Invalid message");

		jest.advanceTimersToNextTimer();

		expect(send).not.toHaveBeenCalled();
	});
});
