import { describe, expect, it } from "vitest";
import {
  canApproveProposal,
  canCancelSetupSession,
  canEditRequirements,
  canExecuteApproved,
  canGenerateProposal,
  isTerminalSetupStatus,
} from "@/server/setup-agent/state-machine";

describe("setup-agent state machine", () => {
  it("marks completed and cancelled as terminal", () => {
    expect(isTerminalSetupStatus("COMPLETED")).toBe(true);
    expect(isTerminalSetupStatus("CANCELLED")).toBe(true);
    expect(isTerminalSetupStatus("EXECUTING")).toBe(false);
  });

  it("allows requirement edits except while executing or recovering", () => {
    expect(canEditRequirements("COLLECTING_REQUIREMENTS")).toBe(true);
    expect(canEditRequirements("AWAITING_APPROVAL")).toBe(true);
    expect(canEditRequirements("EXECUTING")).toBe(false);
    expect(canEditRequirements("PARTIALLY_COMPLETED")).toBe(false);
    expect(canEditRequirements("FAILED")).toBe(false);
    expect(canEditRequirements("COMPLETED")).toBe(false);
  });

  it("gates proposal generate / approve / execute", () => {
    expect(canGenerateProposal("COLLECTING_REQUIREMENTS")).toBe(true);
    expect(canGenerateProposal("EXECUTING")).toBe(false);
    expect(canApproveProposal("AWAITING_APPROVAL")).toBe(true);
    expect(canApproveProposal("COMPLETED")).toBe(false);
    expect(canExecuteApproved("AWAITING_APPROVAL")).toBe(true);
    expect(canExecuteApproved("PARTIALLY_COMPLETED")).toBe(true);
    expect(canExecuteApproved("FAILED")).toBe(true);
    expect(canExecuteApproved("COLLECTING_REQUIREMENTS")).toBe(false);
  });

  it("allows cancel from non-executing non-terminal states", () => {
    expect(canCancelSetupSession("COLLECTING_REQUIREMENTS")).toBe(true);
    expect(canCancelSetupSession("FAILED")).toBe(true);
    expect(canCancelSetupSession("EXECUTING")).toBe(false);
    expect(canCancelSetupSession("COMPLETED")).toBe(false);
  });
});
