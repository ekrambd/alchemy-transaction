const http = require("http");
const { ethers } = require("ethers");

const provider = new ethers.providers.JsonRpcProvider("https://ethereum-rpc.publicnode.com/");

// Helper function
function sendJSON(res, code, data) {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
}

function parseRequestBody(req, rawBody) {
    const contentType = (req.headers["content-type"] || "").toLowerCase();

    if (contentType.includes("multipart/form-data")) {
        const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
        if (!boundaryMatch) return {};
        const boundary = boundaryMatch[1] || boundaryMatch[2];
        const parts = rawBody.split(`--${boundary}`);
        const result = {};

        for (const part of parts) {
            const headerEnd = part.indexOf("\r\n\r\n");
            if (headerEnd === -1) continue;
            const headers = part.slice(0, headerEnd);
            const nameMatch = headers.match(/name="([^"]+)"/i);
            if (!nameMatch) continue;
            let value = part.slice(headerEnd + 4);
            if (value.endsWith("\r\n")) {
                value = value.slice(0, -2);
            }
            result[nameMatch[1]] = value;
        }
        return result;
    }

    if (contentType.includes("application/x-www-form-urlencoded")) {
        return Object.fromEntries(new URLSearchParams(rawBody));
    }

    if (!rawBody.trim()) return {};
    return JSON.parse(rawBody);
}

const server = http.createServer(async (req, res) => {

    console.log("Incoming request:", req.method, req.url);

    if (req.method === "POST" && req.url === "/check-tx") {

        let body = "";

        req.on("data", chunk => body += chunk);

        req.on("end", async () => {
            try {
                if (!body.trim()) {
                    return sendJSON(res, 400, { status: false, message: "Empty body", data: {} });
                }

                let data;
                try {
                    data = JSON.parse(body);
                } catch (err) {
                    return sendJSON(res, 400, { status: false, message: "Invalid JSON", data: {} });
                }

                // Required fields (remove from_address)
                const required = ["transaction_hash", "from_timestamp", "to_timestamp", "to_address"];
                for (const f of required) {
                    if (!data[f]) {
                        return sendJSON(res, 400, { status: false, message: `${f} is required`, data: {} });
                    }
                }

                const { transaction_hash, from_timestamp, to_timestamp, to_address } = data;

                // Fetch transaction
                const tx = await provider.getTransaction(transaction_hash);
                if (!tx) {
                    return sendJSON(res, 404, { status: false, message: "Transaction not found", data: {} });
                }

                // Fetch receipt
                const receipt = await provider.getTransactionReceipt(transaction_hash);
                if (!receipt) {
                    return sendJSON(res, 404, { status: false, message: "Receipt not found", data: {} });
                }

                // Fetch block timestamp
                const block = await provider.getBlock(receipt.blockNumber);
                const txTimestamp = block.timestamp;

                // Check timestamp range
                if (txTimestamp < from_timestamp || txTimestamp > to_timestamp) {
                    return sendJSON(res, 200, {
                        status: false,
                        message: "Transaction timestamp out of range",
                        data: {}
                    });
                }

                // Parse Transfer event
                const abi = ["event Transfer(address indexed from, address indexed to, uint256 value)"];
                const iface = new ethers.utils.Interface(abi);
                const tokenAbi = ["function decimals() view returns (uint8)"];

                let finalData = {};
                let foundSuccess = false;

                for (const log of receipt.logs) {
                    try {
                        const parsed = iface.parseLog(log);
                        const token = new ethers.Contract(log.address, tokenAbi, provider);
                        const decimals = await token.decimals();

                        const amount = ethers.utils.formatUnits(parsed.args.value, decimals);

                        const isMatch = parsed.args.to.toLowerCase() === to_address.toLowerCase();

                        if (isMatch) {
                            foundSuccess = true;

                            finalData = {
                                contract_address: log.address,
                                from: parsed.args.from,
                                to: parsed.args.to,
                                amount,
                                timestamp: txTimestamp,
                                status: "success"
                            };
                        }

                    } catch (err) {
                        // Ignore non-transfer logs
                    }
                }

                if (!foundSuccess) {
                    return sendJSON(res, 404, {
                        status: false,
                        message: "No matching transfer found",
                        data: {}
                    });
                }

                // Success response
                return sendJSON(res, 200, {
                    status: true,
                    message: "Transaction valid",
                    data: finalData
                });

            } catch (err) {
                return sendJSON(res, 500, {
                    status: false,
                    message: "Server error: " + err.message,
                    data: {}
                });
            }
        });

        return;
    }

    if (req.method === "POST" && req.url === "/send-email-alchemy") {
        let body = "";
        req.on("data", chunk => body += chunk);
        req.on("end", async () => {
            try {
                let data = {};
                try {
                    data = parseRequestBody(req, body);
                } catch (err) {
                    return sendJSON(res, 422, {
                        status: false,
                        message: "Please fill all required fields.",
                        errors: { body: ["Invalid request body"] }
                    });
                }

                const required = ["email", "body", "subject", "name"];
                const errors = {};
                for (const field of required) {
                    if (typeof data[field] !== "string" || !data[field].trim()) {
                        errors[field] = [`The ${field} field is required.`];
                    }
                }

                if (Object.keys(errors).length > 0) {
                    return sendJSON(res, 422, {
                        status: false,
                        message: "Please fill all required fields.",
                        errors
                    });
                }

                const resendRes = await fetch("https://api.resend.com/emails", {
                    method: "POST",
                    headers: {
                        "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        from: "Alchemy <info@alchemytrader.org>",
                        to: data.email,
                        subject: data.subject,
                        html: `<p>${data.body}</p>`
                    })
                });

                if (resendRes.status === 200) {
                    return sendJSON(res, 200, {
                        status: true,
                        message: "Please check your email inbox or spam to get OTP"
                    });
                }

                return sendJSON(res, 500, {
                    status: false,
                    message: "Something Went Wrong"
                });
            } catch (err) {
                return sendJSON(res, 500, {
                    status: false,
                    code: err.code || 0,
                    message: err.message
                });
            }
        });

        return;
    }

    sendJSON(res, 404, { status: false, message: "Not Found", data: {} });
});

server.listen(3000, () => {
    console.log("Node.js API running on port 3000");
});
