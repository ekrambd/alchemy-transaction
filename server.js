const http = require("http");
const { ethers } = require("ethers");

const provider = new ethers.providers.JsonRpcProvider("https://ethereum-rpc.publicnode.com/");

// Helper function
function sendJSON(res, code, data) {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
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

    sendJSON(res, 404, { status: false, message: "Not Found", data: {} });
});

server.listen(3000, () => {
    console.log("Node.js API running on port 3000");
});
