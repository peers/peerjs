import "./setup";
import { Peer } from "../lib/peer";
import { Server } from "mock-socket";
import {
	ConnectionType,
	PeerErrorType,
	ServerMessageType,
	SocketEventType,
} from "../lib/enums";
import type { MediaConnection } from "../lib/mediaconnection";
import { expect, beforeAll, afterAll, describe, it, jest } from "@jest/globals";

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

	describe("cleanup multiple connections to the same peer", () => {
		it("should close all connections to a peer on destroy()", (done) => {
			const mockServer = new Server(
				"ws://localhost:8081/peerjs?key=peerjs&id=1&token=testToken",
			);

			mockServer.on("connection", (socket) => {
				socket.send(JSON.stringify({ type: ServerMessageType.Open }));
				for (const connectionId of ["mc_1", "mc_2", "mc_3"]) {
					socket.send(
						JSON.stringify({
							type: ServerMessageType.Offer,
							src: "2",
							payload: {
								type: ConnectionType.Media,
								connectionId,
								sdp: {},
							},
						}),
					);
				}
			});

			const peer = new Peer("1", { port: 8081, host: "localhost" });
			const connections: MediaConnection[] = [];
			const closeSpies: ReturnType<typeof jest.spyOn>[] = [];

			peer.on("call", (conn) => {
				connections.push(conn);
				closeSpies.push(jest.spyOn(conn, "close"));

				if (connections.length === 3) {
					try {
						peer.destroy();

						for (const spy of closeSpies) {
							expect(spy).toHaveBeenCalledTimes(1);
						}
						for (const c of connections) {
							expect(c.provider).toBeNull();
						}
						done();
					} catch (err) {
						done(err as Error);
					} finally {
						mockServer.stop();
					}
				}
			});
		});

		it("should close all connections to a peer on Leave message", (done) => {
			const mockServer = new Server(
				"ws://localhost:8082/peerjs?key=peerjs&id=1&token=testToken",
			);
			let clientSocket: any;

			mockServer.on("connection", (socket) => {
				clientSocket = socket;
				socket.send(JSON.stringify({ type: ServerMessageType.Open }));
				for (const connectionId of ["mc_1", "mc_2", "mc_3"]) {
					socket.send(
						JSON.stringify({
							type: ServerMessageType.Offer,
							src: "2",
							payload: {
								type: ConnectionType.Media,
								connectionId,
								sdp: {},
							},
						}),
					);
				}
			});

			const peer = new Peer("1", { port: 8082, host: "localhost" });
			const connections: MediaConnection[] = [];
			const closeSpies: ReturnType<typeof jest.spyOn>[] = [];

			peer.on("call", (conn) => {
				connections.push(conn);
				closeSpies.push(jest.spyOn(conn, "close"));

				if (connections.length === 3) {
					peer.socket.once(SocketEventType.Message, () => {
						try {
							for (const spy of closeSpies) {
								expect(spy).toHaveBeenCalledTimes(1);
							}
							for (const c of connections) {
								expect(c.provider).toBeNull();
							}
							done();
						} catch (err) {
							done(err as Error);
						} finally {
							peer.destroy();
							mockServer.stop();
						}
					});

					clientSocket.send(
						JSON.stringify({ type: ServerMessageType.Leave, src: "2" }),
					);
				}
			});
		});
	});
});
