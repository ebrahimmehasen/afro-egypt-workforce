import { prisma } from "@/lib/prisma";
import { smsProviderState } from "@/lib/sms/config";
import { planApprovalSms, type ApprovalSmsEvent } from "@/lib/sms/approval";
import { storedRecipient, type SmsRecipientState } from "@/lib/sms/log";

/**
 * After a decision about an employee's own request: if that event's template is switched on and the employee has a
 * phone, record the message in the SMS log (status "not_sent" while no provider is wired, so nothing leaves the
 * system). Never throws: an SMS problem must not undo or block an approval.
 */
export async function queueApprovalSms(event: ApprovalSmsEvent, employeeId: string, vars: Record<string, string | number>): Promise<void> {
  try {
    const [template, employee] = await Promise.all([
      prisma.approvalSmsTemplate.findUnique({ where: { eventKey: event } }),
      prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, name: true, phone: true } }),
    ]);
    if (!employee) return;
    const plan = planApprovalSms(template, employee.phone, { name: employee.name, ...vars });
    if (plan.action === "skip") return;
    const state = smsProviderState();
    const status: SmsRecipientState = state.configured ? "queued" : "not_sent";
    await prisma.smsMessage.create({
      data: {
        audience: "employee",
        audienceRef: employee.id,
        body: plan.body,
        recipientCount: 1,
        withoutPhoneCount: 0,
        recipientsJson: JSON.stringify([storedRecipient({ id: employee.id, name: employee.name, phone: employee.phone }, status)]),
        status,
        createdBy: `auto: ${event}`,
      },
    });
  } catch {
    // swallowed on purpose, see above
  }
}
