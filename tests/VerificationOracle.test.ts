import { describe, it, expect, beforeEach } from "vitest";
import { stringUtf8CV, uintCV, asciiCV, buffCV, tupleCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_PROJECT_ID = 101;
const ERR_INVALID_SEQUESTRATION_AMOUNT = 102;
const ERR_INVALID_TIMESTAMP = 103;
const ERR_INVALID_ORACLE = 104;
const ERR_VERIFICATION_ALREADY_EXISTS = 105;
const ERR_VERIFICATION_NOT_FOUND = 106;
const ERR_INVALID_SIGNATURE = 107;
const ERR_INVALID_DATA_HASH = 108;
const ERR_ORACLE_NOT_REGISTERED = 109;
const ERR_MAX_ORACLES_EXCEEDED = 110;
const ERR_INVALID_THRESHOLD = 111;
const ERR_INVALID_STATUS = 112;
const ERR_INVALID_LOCATION = 113;
const ERR_INVALID_METRIC = 114;
const ERR_INVALID_PROOF = 115;
const ERR_INSUFFICIENT_QUORUM = 116;
const ERR_ALREADY_VOTED = 117;
const ERR_VOTING_PERIOD_EXPIRED = 118;
const ERR_INVALID_REWARD_CONTRACT = 119;
const ERR_INVALID_NFT_CONTRACT = 120;

interface Oracle {
  active: boolean;
  score: number;
}

interface Verification {
  projectId: number;
  sequestrationAmount: number;
  timestamp: number;
  dataHash: Uint8Array;
  location: string;
  metric: string;
  status: string;
  submitter: string;
}

interface VerificationVotes {
  votes: number;
  quorumReached: boolean;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class VerificationOracleMock {
  state: {
    nextVerificationId: number;
    oracleThreshold: number;
    maxOracles: number;
    votingPeriod: number;
    rewardContract: string | null;
    nftContract: string | null;
    oracles: Map<string, Oracle>;
    verifications: Map<number, Verification>;
    verificationVotes: Map<number, VerificationVotes>;
    oracleVotes: Map<string, boolean>;
    verificationProofs: Map<number, Uint8Array>;
  } = {
    nextVerificationId: 0,
    oracleThreshold: 3,
    maxOracles: 10,
    votingPeriod: 144,
    rewardContract: null,
    nftContract: null,
    oracles: new Map(),
    verifications: new Map(),
    verificationVotes: new Map(),
    oracleVotes: new Map(),
    verificationProofs: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  contractCalls: Array<{ contract: string; method: string; args: any[] }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextVerificationId: 0,
      oracleThreshold: 3,
      maxOracles: 10,
      votingPeriod: 144,
      rewardContract: null,
      nftContract: null,
      oracles: new Map(),
      verifications: new Map(),
      verificationVotes: new Map(),
      oracleVotes: new Map(),
      verificationProofs: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.contractCalls = [];
  }

  registerOracle(oracle: string): Result<boolean> {
    if (this.state.oracles.size >= this.state.maxOracles) return { ok: false, value: ERR_MAX_ORACLES_EXCEEDED };
    if (this.state.oracles.has(oracle)) return { ok: false, value: ERR_ORACLE_NOT_REGISTERED };
    this.state.oracles.set(oracle, { active: true, score: 0 });
    return { ok: true, value: true };
  }

  setOracleThreshold(newThreshold: number): Result<boolean> {
    if (this.caller !== this.state.rewardContract) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newThreshold <= 0 || newThreshold > this.state.maxOracles) return { ok: false, value: ERR_INVALID_THRESHOLD };
    this.state.oracleThreshold = newThreshold;
    return { ok: true, value: true };
  }

  setRewardContract(contract: string): Result<boolean> {
    if (this.state.rewardContract !== null) return { ok: false, value: ERR_INVALID_REWARD_CONTRACT };
    this.state.rewardContract = contract;
    return { ok: true, value: true };
  }

  setNftContract(contract: string): Result<boolean> {
    if (this.state.nftContract !== null) return { ok: false, value: ERR_INVALID_NFT_CONTRACT };
    this.state.nftContract = contract;
    return { ok: true, value: true };
  }

  submitVerification(
    projectId: number,
    sequestrationAmount: number,
    dataHash: Uint8Array,
    location: string,
    metric: string,
    proof: Uint8Array,
    signature: Uint8Array
  ): Result<number> {
    if (projectId <= 0) return { ok: false, value: ERR_INVALID_PROJECT_ID };
    if (sequestrationAmount <= 0) return { ok: false, value: ERR_INVALID_SEQUESTRATION_AMOUNT };
    if (dataHash.length !== 32) return { ok: false, value: ERR_INVALID_DATA_HASH };
    if (!location || location.length > 100) return { ok: false, value: ERR_INVALID_LOCATION };
    if (!["CO2", "biomass", "soil-carbon"].includes(metric)) return { ok: false, value: ERR_INVALID_METRIC };
    if (proof.length === 0) return { ok: false, value: ERR_INVALID_PROOF };
    const id = this.state.nextVerificationId;
    this.state.verifications.set(id, {
      projectId,
      sequestrationAmount,
      timestamp: this.blockHeight,
      dataHash,
      location,
      metric,
      status: "pending",
      submitter: this.caller,
    });
    this.state.verificationVotes.set(id, { votes: 0, quorumReached: false });
    this.state.verificationProofs.set(id, proof);
    this.state.nextVerificationId++;
    return { ok: true, value: id };
  }

  voteOnVerification(verificationId: number, vote: boolean): Result<boolean> {
    const oracle = this.state.oracles.get(this.caller);
    if (!oracle) return { ok: false, value: ERR_ORACLE_NOT_REGISTERED };
    const verification = this.state.verifications.get(verificationId);
    if (!verification) return { ok: false, value: ERR_VERIFICATION_NOT_FOUND };
    const votes = this.state.verificationVotes.get(verificationId);
    if (!votes) return { ok: false, value: ERR_VERIFICATION_NOT_FOUND };
    const voteKey = `${verificationId}-${this.caller}`;
    if (this.state.oracleVotes.has(voteKey)) return { ok: false, value: ERR_ALREADY_VOTED };
    if (verification.status !== "pending") return { ok: false, value: ERR_INVALID_STATUS };
    if (this.blockHeight > verification.timestamp + this.state.votingPeriod) return { ok: false, value: ERR_VOTING_PERIOD_EXPIRED };
    if (!oracle.active) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.oracleVotes.set(voteKey, vote);
    if (vote) {
      const newVotes = votes.votes + 1;
      this.state.verificationVotes.set(verificationId, { votes: newVotes, quorumReached: newVotes >= this.state.oracleThreshold });
      if (newVotes >= this.state.oracleThreshold) {
        this.state.verifications.set(verificationId, { ...verification, status: "approved" });
        this.triggerRewards(verificationId);
      }
    }
    return { ok: true, value: true };
  }

  private triggerRewards(verificationId: number): void {
    const verification = this.state.verifications.get(verificationId);
    if (!verification || !this.state.rewardContract || !this.state.nftContract) return;
    this.contractCalls.push({
      contract: this.state.rewardContract,
      method: "distribute-rewards",
      args: [verification.projectId, verification.sequestrationAmount, verification.submitter],
    });
    this.contractCalls.push({
      contract: this.state.nftContract,
      method: "mint-credit-nft",
      args: [verificationId, verification.submitter],
    });
  }

  getVerification(id: number): Verification | null {
    return this.state.verifications.get(id) || null;
  }

  getVerificationCount(): Result<number> {
    return { ok: true, value: this.state.nextVerificationId };
  }

  checkVerificationStatus(id: number): Result<string> {
    const verification = this.state.verifications.get(id);
    if (!verification) return { ok: false, value: "" };
    return { ok: true, value: verification.status };
  }
}

describe("VerificationOracle", () => {
  let contract: VerificationOracleMock;

  beforeEach(() => {
    contract = new VerificationOracleMock();
    contract.reset();
  });

  it("registers an oracle successfully", () => {
    const result = contract.registerOracle("ST2ORACLE");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const oracle = contract.state.oracles.get("ST2ORACLE");
    expect(oracle?.active).toBe(true);
    expect(oracle?.score).toBe(0);
  });

  it("rejects registering more than max oracles", () => {
    contract.state.maxOracles = 1;
    contract.registerOracle("ST2ORACLE");
    const result = contract.registerOracle("ST3ORACLE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_ORACLES_EXCEEDED);
  });

  it("sets oracle threshold successfully", () => {
    contract.state.rewardContract = "ST1TEST";
    const result = contract.setOracleThreshold(5);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.oracleThreshold).toBe(5);
  });

  it("rejects invalid oracle threshold", () => {
    contract.state.rewardContract = "ST1TEST";
    const result = contract.setOracleThreshold(11);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_THRESHOLD);
  });

  it("sets reward contract successfully", () => {
    const result = contract.setRewardContract("STREWARD");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.rewardContract).toBe("STREWARD");
  });

  it("rejects setting reward contract twice", () => {
    contract.setRewardContract("STREWARD");
    const result = contract.setRewardContract("STNEW");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_REWARD_CONTRACT);
  });

  it("submits verification successfully", () => {
    const dataHash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(256).fill(2);
    const signature = new Uint8Array(65).fill(3);
    const result = contract.submitVerification(1, 1000, dataHash, "ForestA", "CO2", proof, signature);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const verification = contract.getVerification(0);
    expect(verification?.projectId).toBe(1);
    expect(verification?.sequestrationAmount).toBe(1000);
    expect(verification?.location).toBe("ForestA");
    expect(verification?.metric).toBe("CO2");
    expect(verification?.status).toBe("pending");
    expect(verification?.submitter).toBe("ST1TEST");
  });

  it("rejects invalid project id in submission", () => {
    const dataHash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(256).fill(2);
    const signature = new Uint8Array(65).fill(3);
    const result = contract.submitVerification(0, 1000, dataHash, "ForestA", "CO2", proof, signature);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PROJECT_ID);
  });

  it("votes on verification successfully and triggers rewards", () => {
    const dataHash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(256).fill(2);
    const signature = new Uint8Array(65).fill(3);
    contract.submitVerification(1, 1000, dataHash, "ForestA", "CO2", proof, signature);
    contract.registerOracle("ST1TEST");
    contract.setRewardContract("STREWARD");
    contract.setNftContract("STNFT");
    contract.state.oracleThreshold = 1;
    const result = contract.voteOnVerification(0, true);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const verification = contract.getVerification(0);
    expect(verification?.status).toBe("approved");
    expect(contract.contractCalls).toHaveLength(2);
    expect(contract.contractCalls[0].method).toBe("distribute-rewards");
    expect(contract.contractCalls[1].method).toBe("mint-credit-nft");
  });

  it("rejects vote by non-oracle", () => {
    const dataHash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(256).fill(2);
    const signature = new Uint8Array(65).fill(3);
    contract.submitVerification(1, 1000, dataHash, "ForestA", "CO2", proof, signature);
    const result = contract.voteOnVerification(0, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ORACLE_NOT_REGISTERED);
  });

  it("rejects duplicate vote", () => {
    const dataHash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(256).fill(2);
    const signature = new Uint8Array(65).fill(3);
    contract.submitVerification(1, 1000, dataHash, "ForestA", "CO2", proof, signature);
    contract.registerOracle("ST1TEST");
    contract.voteOnVerification(0, true);
    const result = contract.voteOnVerification(0, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_VOTED);
  });

  it("rejects vote after voting period", () => {
    const dataHash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(256).fill(2);
    const signature = new Uint8Array(65).fill(3);
    contract.submitVerification(1, 1000, dataHash, "ForestA", "CO2", proof, signature);
    contract.registerOracle("ST1TEST");
    contract.blockHeight += 145;
    const result = contract.voteOnVerification(0, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_VOTING_PERIOD_EXPIRED);
  });

  it("gets verification count correctly", () => {
    const dataHash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(256).fill(2);
    const signature = new Uint8Array(65).fill(3);
    contract.submitVerification(1, 1000, dataHash, "ForestA", "CO2", proof, signature);
    contract.submitVerification(2, 2000, dataHash, "ForestB", "biomass", proof, signature);
    const result = contract.getVerificationCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("checks verification status correctly", () => {
    const dataHash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(256).fill(2);
    const signature = new Uint8Array(65).fill(3);
    contract.submitVerification(1, 1000, dataHash, "ForestA", "CO2", proof, signature);
    const result = contract.checkVerificationStatus(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe("pending");
    const result2 = contract.checkVerificationStatus(99);
    expect(result2.ok).toBe(false);
  });

  it("rejects invalid metric in submission", () => {
    const dataHash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(256).fill(2);
    const signature = new Uint8Array(65).fill(3);
    const result = contract.submitVerification(1, 1000, dataHash, "ForestA", "invalid", proof, signature);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_METRIC);
  });

  it("rejects invalid data hash length", () => {
    const dataHash = new Uint8Array(31).fill(1);
    const proof = new Uint8Array(256).fill(2);
    const signature = new Uint8Array(65).fill(3);
    const result = contract.submitVerification(1, 1000, dataHash, "ForestA", "CO2", proof, signature);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DATA_HASH);
  });
});