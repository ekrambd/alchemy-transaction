const { ethers } = require("ethers");

const RPC_URL = "https://polygon-rpc.com";
const PRIVATE_KEY = "c2629da97ddd52b6043e7c5a61af25d74b68691d3035b77ed1424d5252f7d162";
const TOKEN_CONTRACT = "0x0097b31b6333E64f7eaf621F26A45dFeb9D70ab2";
const PRESALE_CONTRACT = "0x0097b31b6333E64f7eaf621F26A45dFeb9D70ab2";

const TOKEN_ABI = [
  "function transfer(address to, uint256 amount) external returns (bool)",
  "function decimals() view returns (uint8)"
];

async function transferTokens(amount) {
  try {
    const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
    const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
    const tokenContract = new ethers.Contract(TOKEN_CONTRACT, TOKEN_ABI, wallet);

    const decimals = await tokenContract.decimals();
    const tokenAmount = ethers.utils.parseUnits(amount.toString(), decimals);

    // 💡 Estimate gas limit
    const gasLimit = await tokenContract.estimateGas.transfer(PRESALE_CONTRACT, tokenAmount);

    // 💡 Set EIP-1559 fees (example: 30 gwei tip, 50 gwei maxFee)
    const maxPriorityFeePerGas = ethers.utils.parseUnits("30", "gwei");
    const maxFeePerGas = ethers.utils.parseUnits("50", "gwei");

    const tx = await tokenContract.transfer(PRESALE_CONTRACT, tokenAmount, {
      gasLimit: gasLimit,
      maxPriorityFeePerGas: maxPriorityFeePerGas,
      maxFeePerGas: maxFeePerGas
    });

    console.log("📤 Transaction sent:", tx.hash);
    const receipt = await tx.wait(1);
    console.log("✅ Transaction confirmed!");
    console.log("Block Number:", receipt.blockNumber);
    console.log("Gas Used:", receipt.gasUsed.toString());
    console.log("Transaction Hash:", receipt.transactionHash);

  } catch (err) {
    console.error("❌ Transfer failed:", err);
  }
}

// Transfer 500,000 tokens
transferTokens(500000);
