#! /usr/bin/env node
import { createServer } from "http";
import { createHash } from "crypto";
const argv = process.argv;

if (argv.length === 4) {
  throw Error("command argument start | connect not provided");
}

function processArgv(argv) {
  const command = argv[2]; // start | connect

  const args = { command };
  const flags = argv.slice(3);
  const entries = [];
  for (let i = 0, j = 1; i < flags.length; i++, j += i) {
    entries.push([flags[i].replace("--", ""), flags[j]]);
    i = j;
  }

  const opts = Object.fromEntries(entries);
  args.options = opts;
  return args;
}

const commandLineArgs = processArgv(argv);

// console.log(commandLineArgs);

const clients = new Map();
function generateId() {
  return Math.floor(Math.random() * 5 + 1); // 1 - 5
}

function decodeFrame(buffer) {
  // 1. Read the first two bytes
  const firstByte = buffer[0];
  const secondByte = buffer[1];

  // 2. Extract frame metadata
  const fin = (firstByte & 0x80) !== 0;
  const opcode = firstByte & 0x0f;

  const masked = (secondByte & 0x80) !== 0;

  let payloadLength = secondByte & 0x7f;

  let offset = 2;

  // 3. Handle extended payload lengths
  if (payloadLength === 126) {
    if (buffer.length < 4) return null;

    payloadLength = buffer.readUInt16BE(offset);
    offset += 2;
  } else if (payloadLength === 127) {
    if (buffer.length < 10) return null;

    const bigLength = buffer.readBigUInt64BE(offset);

    if (bigLength > 1024n * 1024n) {
      throw new Error("Payload too large");
    }

    payloadLength = Number(bigLength);
    offset += 8;
  }

  // 4. Check whether the client frame is masked
  if (!masked) {
    throw new Error("Client frame must be masked");
  }

  // 5. Ensure the complete masking key and payload arrived
  if (buffer.length < offset + 4 + payloadLength) {
    return null;
  }

  // 6. Extract masking key
  const maskingKey = buffer.subarray(offset, offset + 4);
  offset += 4;

  // 7. Extract the masked payload
  const payload = Buffer.from(buffer.subarray(offset, offset + payloadLength));

  // 8. Unmask the payload using XOR
  for (let i = 0; i < payload.length; i++) {
    payload[i] ^= maskingKey[i % 4];
  }

  // 9. Return decoded frame information
  return {
    fin,
    opcode,
    masked,
    payloadLength,
    message: payload.toString("utf8"),
    payload,
    bytesConsumed: offset + payloadLength,
  };
}

switch (commandLineArgs.command) {
  case "start":
    const port = parseInt(commandLineArgs.options.port);
    const baseUrl = `ws://localhost:${port}`;
    const clientId = generateId();

    const server = createServer((req, res) => {
      res.end("Websocket connection is required");
    });

    server.on("upgrade", (req, socket, head) => {
      //client wants the server to approve it received the handshake , prevents the server from accepting no-websocket connections
      const key = req.headers["sec-websocket-key"];
      const guid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

      const accept = createHash("sha-1")
        .update(key + guid)
        .digest("base64");

      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          "Upgrade: webSocket\r\n" +
          "Connection: upgrade\r\n" +
          `Sec-websocket-accept: ${accept}\r\n\r\n`,
      );

      socket.on("data", (data) => {
        console.log("Received raw data:", data);
        console.log("Received as string:", decodeFrame(data).message);
      });

      console.log("Client connected to broadcast server");
    });

    server.listen(port, () => {
      console.log(`Broadcast server listening at ${baseUrl}`);
    });

    break;
  case "connect":
    // web socket client
    try {
      const url = new URL(commandLineArgs.options.url);

      const websocket = new WebSocket(url);

      websocket.addEventListener("open", () => {
        console.log(
          "Client connected to broadcast server at",
          commandLineArgs.options.url,
        );

        websocket.send("Hello server");
      });
      websocket.addEventListener("error", (err) =>
        console.error("Websocket error:", err),
      );

      websocket.addEventListener("message", (event) => {
        console.log("Message from broadcast server:", event.data);
      });

      websocket.addEventListener("close", (event) => {
        console.log("WebSocket closed");
        console.log("Code:", event.code);
        console.log("Reason:", event.reason);
        console.log("Clean:", event.wasClean);
      });
    } catch (err) {
      console.error(err.message);
    }

    break;
}

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
});
