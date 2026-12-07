import { describe, expect, it } from "vitest";
import { buildChanges } from "./detail-changes";
import { PortalDetailError, parsePortalDetail } from "./detail-parser";

/**
 * The portal's details page as Ctrl+A / Ctrl+C gives it. Same layout as the
 * real page; every personal value here is made up.
 */
const PAGE = `Application Number: NP-MPMK25-1234567
Application Details
State:
Madhya Pradesh
Name of Discom:
M.P.Madhya Kshetra Vidyut Vitran Co.
Full Name of Premises Owner Person:
Test Consumer Wo Shri Example
Gender:
Female
Address of Premises for installation:
12 Sample Colony Betul
Pincode:
460001
Type of Location:
Urban
Urban Local Body Name:
Betul
Consumer Account Number (CA No.):
2300000001
Mobile:
9000000001
Email:
-
District:
Betul
Application Submission Date:
11/03/2025
SC/ST Status :
-
Circle Name:
Betul
Division Name:
Betul South Division
Subdivision Name:
Betul Zone 2
Scheme Name:
PM Surya Ghar: Muft Bijli Yojana
Bank Name:
Bank of Maharashtra
IFSC Code:
MAHB0000001
Account Holder Name:
TEST CONSUMER
Name as per Bank:
TEST CONSUMER
Account Number:
11112222333
Bank Remarks:
Account Verification Successful
Give Up Subsidy:
No
DCR Category Type:
With DCR
Bank Account Type:
Loan
Total Cost of RTS Installation:
-
Solar Rooftop Details
Sanctioned Load (kW):
4.000
Proposed Capacity (kWp):
3.240
Latitude:
21.900001
Longitude:
77.880001
Category Name:
Residential
Existing Installed Capacity (kWp):
0.000
Net Eligible Capacity (kWp):
3.000
Name of Vendor:
BHIM ENERGY SOLUTIONS
Loan Details
Current Status of Loan:
Disbursed
Loan Application Number:
ANS-SOLAR-0000001-0000001
Sanction Date:
20/06/2026
Sanction Amount (Rs):
1,95,000
Processing Fees (Rs):
0.000
Feasibility Details
Feasibility Date:
11/03/2025
Status:
Approved with Applied Capacity
Remarks:
-
Feasibility Person:
-
Approved capacity (kWp):
3.240
Installation Details
Installation Date:
05/08/2026
Name of Vendor:
BHIM ENERGY SOLUTIONS
Total Inverter Capacity (kVA):
3.600
Solar Connection Type:
Single Phase
Total Module Capacity (kWp):
3.240
Is Authorised Partner:
No
Sr.No.\tManufacturer of Inverter\tCapacity/Rating (kVA) of each Inverter\tQuantity of Inverter\tSerial Number of Inverter
1\tPOLYCAB\t3.600\t1\t
INV-TEST-0001
Sr.No.\tManufacturer of PV Module\tCapacity/Rating (Wp) of each PV Module\tQuantity of PV Module\tSerial Number of PV Module
1\tWaaree Energies Limited\t540.000\t4\t
WS0000000001
WS0000000002
WS0000000003
WS0000000004
2\tWaaree Energies Limited\t580.000\t2\t
WS0000000005
WS0000000006
Inspection Details
Final Inspection Date:
17/08/2026
Designation:
manager
Option selected during Inspection:
Approve installation site inspection
Name of Inspecting Person:
Test Inspector
Net Meter Date:
12/08/2026
Remarks filled during inspection:
meter installed and working properly
Checklist filled during Inspection:
1.\tCopy of Electricity bill has been uploaded\tYES
2.\tChecked for consumer category as per electricity bill is residential\tYES
3.\tGeo-tagged Photograph of the RTS installation\tNO
Subsidy Details
Subsidy Amount (Rs):
78,000
Claim Submission Date:
02/09/2026
Subsidy Status:
Disbursed
Pfms Status:
-
Claim Resubmission Date:
`;

describe("parsePortalDetail", () => {
  const d = parsePortalDetail(PAGE);

  it("finds the application number", () => {
    expect(d.applicationNumber).toBe("NP-MPMK25-1234567");
  });

  it("reads application fields, dates and dashes", () => {
    expect(d.application).toMatchObject({
      gender: "Female",
      pincode: "460001",
      consumerNumber: "2300000001",
      mobile: "9000000001",
      email: null,
      scStStatus: null,
      submittedOn: "2025-03-11",
      subDivision: "Betul Zone 2",
      scheme: "PM Surya Ghar: Muft Bijli Yojana",
      ifsc: "MAHB0000001",
      accountNumber: "11112222333",
      giveUpSubsidy: false,
      dcrCategory: "With DCR",
      totalCost: null,
    });
  });

  it("keeps repeated labels apart by section", () => {
    expect(d.feasibility.status).toBe("Approved with Applied Capacity");
    expect(d.rooftop.vendor).toBe("BHIM ENERGY SOLUTIONS");
    expect(d.installation?.vendor).toBe("BHIM ENERGY SOLUTIONS");
  });

  it("reads Indian-grouped amounts and coordinates", () => {
    expect(d.loan.sanctionAmount).toBe(195000);
    expect(d.loan.sanctionedOn).toBe("2026-06-20");
    expect(d.rooftop.latitude).toBe(21.900001);
    expect(d.subsidy?.amount).toBe(78000);
  });

  it("reads the equipment tables with serials on the following lines", () => {
    expect(d.installation?.inverters).toEqual([
      { make: "POLYCAB", rating: 3.6, quantity: 1, serials: ["INV-TEST-0001"] },
    ]);
    expect(d.installation?.modules.map((m) => [m.rating, m.quantity, m.serials.length])).toEqual([
      [540, 4, 4],
      [580, 2, 2],
    ]);
    expect(d.installation?.connectionType).toBe("Single Phase");
  });

  it("reads the inspection and checklist", () => {
    expect(d.inspection).toMatchObject({ on: "2026-08-17", netMeterOn: "2026-08-12", inspector: "Test Inspector" });
    expect(d.inspection?.checklist).toHaveLength(3);
    expect(d.inspection?.checklist[2]).toEqual({ item: "Geo-tagged Photograph of the RTS installation", answer: "NO" });
  });

  it("treats a trailing label with nothing after it as empty", () => {
    expect(d.subsidy?.claimResubmittedOn).toBeNull();
    expect(d.subsidy?.pfmsStatus).toBeNull();
  });

  it("returns null sections for a job not yet installed", () => {
    const short = PAGE.slice(0, PAGE.indexOf("Installation Details"));
    const p = parsePortalDetail(short);
    expect(p.installation).toBeNull();
    expect(p.inspection).toBeNull();
    expect(p.subsidy).toBeNull();
    expect(p.feasibility.approvedKw).toBe(3.24);
  });

  it("reads 'Label: value' on one line too", () => {
    const p = parsePortalDetail("NP-MPMK26-1\nApplication Details\nGender: Male\nPincode: 460001\n");
    expect(p.application.gender).toBe("Male");
    expect(p.application.pincode).toBe("460001");
  });

  it("refuses text with no application number", () => {
    expect(() => parsePortalDetail("hello")).toThrow(PortalDetailError);
  });
});


describe("buildChanges", () => {
  const d = parsePortalDetail(PAGE);
  const by = (cs: ReturnType<typeof buildChanges>) => Object.fromEntries(cs.map((c) => [c.key, c]));

  it("marks empty CRM fields new, equal ones same, others different", () => {
    const c = by(
      buildChanges(d, { gender: null, pinCode: "460001", plantKw: "3.24", mobile: "9999999999", panelSerials: [] }, { canSeeMoney: true }),
    );
    expect(c.gender?.status).toBe("new");
    expect(c.pinCode?.status).toBe("same");
    expect(c.plantKw?.status).toBe("same"); // 3.240 vs 3.24
    expect(c.mobile).toMatchObject({ status: "different", current: "9999999999", incoming: "9000000001" });
    expect(c.panelSerials?.status).toBe("new");
    expect(c.inverterPhase?.incoming).toBe("SINGLE");
    expect(c.totalPanels?.incoming).toBe("6");
    expect(c.panelWattPeak).toBeUndefined(); // two ratings — no single figure
  });

  it("compares serial lists as sets, ignoring order and case", () => {
    const c = by(
      buildChanges(d, { panelSerials: ["ws0000000006", "WS0000000005", "WS0000000004", "WS0000000003", "WS0000000002", "WS0000000001"] }, { canSeeMoney: true }),
    );
    expect(c.panelSerials?.status).toBe("same");
  });

  it("never offers to move a status backwards", () => {
    const c = by(buildChanges(d, { loanStatus: "DISBURSED", subsidyStatus: "APPLIED" }, { canSeeMoney: true }));
    expect(c.loanStatus?.status).toBe("same");
    expect(c.subsidyStatus).toMatchObject({ status: "different", incoming: "RECEIVED" });
  });

  it("leaves loan and subsidy out for someone who cannot see money", () => {
    const keys = buildChanges(d, {}, { canSeeMoney: false }).map((c) => c.key);
    expect(keys).not.toContain("loanAmount");
    expect(keys).not.toContain("subsidyExpected");
    expect(keys).not.toContain("loanStatus");
    expect(keys).toContain("installationDate");
  });
});
