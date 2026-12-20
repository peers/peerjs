import "./setup";
import { Peer } from "../lib/peer";
import type { MediaConnection } from "../lib/mediaconnection";
import { Server } from "mock-socket";
import { ConnectionType, PeerErrorType, ServerMessageType } from "../lib/enums";
import { expect, beforeAll, afterAll, describe, it } from "@jest/globals";

const createMockServer = (): Server => {
	const fakeURL = "ws://localhost:8080/peerjs?key=peerjs&id=1&token=testToken";
	const mockServer = new Server(fakeURL);

	mockServer.on("connection", (socket) => {
		//@ts-ignore
		socket.on("message", (data) => {
			socket.send("test message from mock server");
		});

		socket.send(JSON.stringify({ type: ServerMessageType.Open }));
	});

	return mockServer;
};
describe("Peer", () => {
	describe("incoming connections", () => {
		const candidate = {
			candidate: "candidate:1 1 UDP 2122252543 192.0.2.1 5000 typ host",
			sdpMid: "0",
			sdpMLineIndex: 0,
		};

		/**
		 * Stub the parts of the fake RTCPeerConnection used by the negotiation and
		 * collect the ICE candidates that `addIceCandidate` receives.
		 */
		const patchRTCPeerConnection = () => {
			const added: unknown[] = [];
			const proto = RTCPeerConnection.prototype as any;
			const savedDescription = (global as any).RTCSessionDescription;
			(global as any).RTCSessionDescription = class RTCSessionDescription {
				constructor(readonly sdp: string) {}
			};
			proto.addIceCandidate = function (ice: unknown) {
				added.push(ice);
				return Promise.resolve();
			};
			proto.setRemoteDescription = function () {
				return Promise.resolve();
			};
			proto.createAnswer = function () {
				return Promise.resolve({ type: "answer", sdp: "v=0" });
			};
			proto.setLocalDescription = function () {
				return Promise.resolve();
			};
			return {
				added,
				restore: () => {
					delete proto.addIceCandidate;
					delete proto.setRemoteDescription;
					delete proto.createAnswer;
					delete proto.setLocalDescription;
					(global as any).RTCSessionDescription = savedDescription;
				},
			};
		};

		it("keeps ICE candidates that arrive before a media offer until answer()", async () => {
			const spy = patchRTCPeerConnection();
			const peer = new Peer("bob", { host: "localhost", port: 8080 });
			const errors: unknown[] = [];
			peer.on("error", (err: any) => {
				if (err.type === PeerErrorType.WebRTC) {
					errors.push(err);
				}
			});

			try {
				(peer as any)._handleMessage({
					type: ServerMessageType.Candidate,
					src: "alice",
					payload: {
						type: ConnectionType.Media,
						connectionId: "mc_1",
						candidate,
					},
				});

				const callPromise = new Promise<MediaConnection>((resolve) =>
					peer.once("call", resolve),
				);
				(peer as any)._handleMessage({
					type: ServerMessageType.Offer,
					src: "alice",
					payload: {
						type: ConnectionType.Media,
						connectionId: "mc_1",
						sdp: "v=0",
					},
				});
				const call = await callPromise;

				expect(call.peerConnection).toBeUndefined();
				expect(errors).toEqual([]);
				expect(spy.added).toEqual([]);

				call.answer(new MediaStream());
				await new Promise((resolve) => setTimeout(resolve, 0));

				expect(errors).toEqual([]);
				expect(spy.added).toEqual([candidate]);
			} finally {
				peer.destroy();
				spy.restore();
			}
		});

		it("still flushes ICE candidates on an incoming data offer", async () => {
			const spy = patchRTCPeerConnection();
			const peer = new Peer("bob", { host: "localhost", port: 8080 });

			try {
				(peer as any)._handleMessage({
					type: ServerMessageType.Candidate,
					src: "alice",
					payload: {
						type: ConnectionType.Data,
						connectionId: "dc_1",
						candidate,
					},
				});
				const connectionPromise = new Promise((resolve) =>
					peer.once("connection", resolve),
				);
				(peer as any)._handleMessage({
					type: ServerMessageType.Offer,
					src: "alice",
					payload: {
						type: ConnectionType.Data,
						connectionId: "dc_1",
						serialization: "binary",
						label: "dc_1",
						reliable: false,
						sdp: "v=0",
					},
				});
				await connectionPromise;
				await new Promise((resolve) => setTimeout(resolve, 0));

				expect(spy.added).toEqual([candidate]);
			} finally {
				peer.destroy();
				spy.restore();
			}
		});
	});

	describe("after construct without parameters", () => {
		it("shouldn't contains any connection", () => {
			const peer = new Peer();

			expect(peer.open).toBe(false);
			expect(peer.connections).toEqual({});
			expect(peer.id).toBeNull();
			expect(peer.disconnected).toBe(false);
			expect(peer.destroyed).toBe(false);

			peer.destroy();
		});
	});

	describe("after construct with parameters", () => {
		it("should contains id and key", () => {
			const peer = new Peer("1", { key: "anotherKey" });

			expect(peer.id).toBe("1");
			expect(peer.options.key).toBe("anotherKey");

			peer.destroy();
		});
	});

	describe.skip("after call to peer #2", () => {
		let mockServer;

		beforeAll(() => {
			mockServer = createMockServer();
		});

		it("Peer#1 should has id #1", (done) => {
			const peer1 = new Peer("1", { port: 8080, host: "localhost" });
			expect(peer1.open).toBe(false);

			const mediaOptions = {
				metadata: { var: "123" },
				constraints: {
					mandatory: {
						OfferToReceiveAudio: true,
						OfferToReceiveVideo: true,
					},
				},
			};

			const track = new MediaStreamTrack();
			const mediaStream = new MediaStream([track]);

			const mediaConnection = peer1.call("2", mediaStream, { ...mediaOptions });

			expect(typeof mediaConnection.connectionId).toBe("string");
			expect(mediaConnection.type).toBe(ConnectionType.Media);
			expect(mediaConnection.peer).toBe("2");
			expect(mediaConnection.options).toEqual(
				// expect.arrayContaining([mediaOptions]),mediaOptions
				expect.objectContaining(mediaOptions),
			);
			expect(mediaConnection.metadata).toEqual(mediaOptions.metadata);
			expect(mediaConnection.peerConnection.getSenders()[0].track.id).toBe(
				track.id,
			);

			peer1.once("open", (id) => {
				expect(id).toBe("1");
				//@ts-ignore
				expect(peer1._lastServerId).toBe("1");
				expect(peer1.disconnected).toBe(false);
				expect(peer1.destroyed).toBe(false);
				expect(peer1.open).toBe(true);

				peer1.destroy();

				expect(peer1.disconnected).toBe(true);
				expect(peer1.destroyed).toBe(true);
				expect(peer1.open).toBe(false);
				expect(peer1.connections).toEqual({});

				done();
			});
		});

		afterAll(() => {
			mockServer.stop();
		});
	});

	describe("reconnect", () => {
		let mockServer;

		beforeAll(() => {
			mockServer = createMockServer();
		});

		it("connect to server => disconnect => reconnect => destroy", (done) => {
			const peer1 = new Peer("1", { port: 8080, host: "localhost" });

			peer1.once("open", () => {
				expect(peer1.open).toBe(true);

				peer1.once("disconnected", () => {
					expect(peer1.disconnected).toBe(true);
					expect(peer1.destroyed).toBe(false);
					expect(peer1.open).toBe(false);

					peer1.once("open", (id) => {
						expect(id).toBe("1");
						expect(peer1.disconnected).toBe(false);
						expect(peer1.destroyed).toBe(false);
						expect(peer1.open).toBe(true);

						peer1.once("disconnected", () => {
							expect(peer1.disconnected).toBe(true);
							expect(peer1.destroyed).toBe(false);
							expect(peer1.open).toBe(false);

							peer1.once("close", () => {
								expect(peer1.disconnected).toBe(true);
								expect(peer1.destroyed).toBe(true);
								expect(peer1.open).toBe(false);

								done();
							});
						});

						peer1.destroy();
					});

					peer1.reconnect();
				});

				peer1.disconnect();
			});
		});

		it("disconnect => reconnect => destroy", (done) => {
			mockServer.stop();

			const peer1 = new Peer("1", { port: 8080, host: "localhost" });

			peer1.once("disconnected", (id) => {
				expect(id).toBe("1");
				expect(peer1.disconnected).toBe(true);
				expect(peer1.destroyed).toBe(false);
				expect(peer1.open).toBe(false);

				peer1.once("open", (id) => {
					expect(id).toBe("1");
					expect(peer1.disconnected).toBe(false);
					expect(peer1.destroyed).toBe(false);
					expect(peer1.open).toBe(true);

					peer1.once("disconnected", () => {
						expect(peer1.disconnected).toBe(true);
						expect(peer1.destroyed).toBe(false);
						expect(peer1.open).toBe(false);

						peer1.once("close", () => {
							expect(peer1.disconnected).toBe(true);
							expect(peer1.destroyed).toBe(true);
							expect(peer1.open).toBe(false);

							done();
						});
					});

					peer1.destroy();
				});

				mockServer = createMockServer();

				peer1.reconnect();
			});
		});

		it("destroy peer if no id and no connection", (done) => {
			mockServer.stop();

			const peer1 = new Peer({ port: 8080, host: "localhost" });

			peer1.once("error", (error) => {
				expect(error.type).toBe(PeerErrorType.ServerError);

				peer1.once("close", () => {
					expect(peer1.disconnected).toBe(true);
					expect(peer1.destroyed).toBe(true);
					expect(peer1.open).toBe(false);

					done();
				});

				mockServer = createMockServer();
			});
		});

		afterAll(() => {
			mockServer.stop();
		});
	});
});
