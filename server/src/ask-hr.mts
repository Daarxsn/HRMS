// Ask HR: answers to everyday questions, written from the rules the system applies and the person's
// own numbers. No AI and no guessing: a question that is not here gets no answer. When a rule
// changes in the code, change its sentence here (test/ask-hr.test.ts checks the numbers).
import { minutesOfTime, POLICY } from './policy.mts';

export type AskFacts = {
  today: string;
  settings: Record<string, string>;
  intern: boolean;
  wfhEnabled: boolean;
  /** Work-from-home days asked for or approved this month. */
  wfhThisMonth: number;
  joinedOn: string | null;
  probationEnd: string | null;
  tenureMonths: number;
  manager: string | null;
  balances: {
    type: string;
    entitlement: number;
    accrued: number;
    used: number;
    pending: number;
    remaining: number;
    reviewRequired: boolean;
  }[];
  /** Company and national holidays from today on, earliest first. */
  holidays: { date: string; name: string; kind: string }[];
  /** Money left in this year's learning budget, in rupees. */
  learningLeft: number;
  policies: { id: string; title: string; body: string }[];
};
export type Answer = {
  id: string;
  group: string;
  question: string;
  /** Other words people use for it. */
  words: string;
  text: string[];
  link?: { to: string; label: string };
};

const LEARNING_BUDGET = 24000;
const LEARNING_DAYS_A_QUARTER = 2;
/** Minutes after the start time before HR decides what a late day counts as (needsLateReview). */
const REVIEW_AFTER = 90;

const days = (n: number) => `${Number(n)} ${Number(n) === 1 ? 'day' : 'days'}`;
const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const clock = (time: string, plus = 0) => {
  const minutes = minutesOfTime(time) + plus;
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
};
const longDate = (date: string) =>
  new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

export function answersFor(f: AskFacts): Answer[] {
  const number = (key: string, fallback: number) => {
    const value = Number(f.settings[key]);
    return f.settings[key] !== undefined && Number.isFinite(value) ? value : fallback;
  };
  const start = f.settings.standard_start || POLICY.standardStart;
  const end = f.settings.standard_end || POLICY.standardEnd;
  const late = f.settings.late_threshold || POLICY.lateThreshold;
  const lunch = number('fixed_lunch_minutes', POLICY.fixedLunchMinutes);
  const metres = number('geofence_meters', POLICY.geofenceMeters);
  const wfhCap = number('wfh_monthly_cap', POLICY.wfhTypicalMonthlyCap) || 4;
  const casualYear = number('leave_casual_sl_entitlement', POLICY.leaveEntitlements.CASUAL);
  const earnedYear = number('leave_earned_entitlement', POLICY.leaveEntitlements.EARNED);
  const floatingYear = number('leave_floating_entitlement', POLICY.leaveEntitlements.FLOATING);
  const mostCarried = number('leave_el_max_carry_forward', 0);
  const review = clock(POLICY.standardStart, REVIEW_AFTER);
  const balance = (type: string) => f.balances.find((b) => b.type === type);
  const casual = balance('CASUAL');
  const earned = balance('EARNED');
  const floating = balance('FLOATING');
  const learning = balance('LEARNING');
  const left = (b: AskFacts['balances'][number] | undefined, what: string) =>
    !b
      ? ''
      : b.reviewRequired
        ? `HR has to check your ${what} balance first.`
        : `You have ${days(b.remaining)} of ${what} left${b.pending ? `, with ${days(b.pending)} more waiting for a decision` : ''}.`;
  const leavePage = { to: '/leave', label: 'Open leave' };
  const attendancePage = { to: '/attendance', label: 'Open attendance' };
  const wfhPage = { to: '/wfh', label: 'Open work from home' };
  const holidays = (kind?: string) =>
    f.holidays.filter((h) => h.date >= f.today && (!kind || h.kind === kind));
  const next = holidays('FIXED')[0];
  const nextFloating = holidays('FLOATING')[0];

  const answers: (Answer | false)[] = [
    // ------------------------------------------------------------ leave
    {
      id: 'leave-left',
      group: 'Leave',
      question: 'How much leave do I have left?',
      words: 'balance remaining days off holidays vacation available count total',
      text: [
        left(casual, 'casual and sick leave'),
        f.intern ? '' : left(earned, 'earned leave'),
        left(floating, 'floating leave'),
      ],
      link: leavePage,
    },
    {
      id: 'leave-ask',
      group: 'Leave',
      question: 'How do I ask for leave?',
      words: 'apply request take time off book submit vacation cover handover',
      text: [
        'Open Leave, choose the kind of leave and the dates, and give a reason. An administrator decides, and you get a notification with the answer.',
        'Leave cannot start in the past. Dates that cross 1 January need one request for each year. You can also name a colleague to cover for you.',
      ],
      link: leavePage,
    },
    {
      id: 'leave-cancel',
      group: 'Leave',
      question: 'Can I cancel a leave request?',
      words: 'withdraw remove change mind undo delete approved',
      text: [
        'Yes, while it is still waiting for a decision: open Leave and withdraw it. Once it has been approved, ask HR to change it.',
      ],
      link: leavePage,
    },
    f.intern
      ? {
          id: 'casual',
          group: 'Leave',
          question: 'How does intern leave work?',
          words: 'casual sick ill unwell accrue earn month carry forward year',
          text: [
            'Interns get 1 day for each month worked, starting with the first month, up to 12 in a year. It covers both casual and sick leave, and days you do not use carry on after 1 January.',
            left(casual, 'casual and sick leave'),
          ],
          link: leavePage,
        }
      : {
          id: 'casual',
          group: 'Leave',
          question: 'How do casual and sick leave work?',
          words: 'cl sl ill unwell medical fever shared yearly carry forward',
          text: [
            `Casual and sick leave share one balance of ${days(casualYear)} a year. It starts again every 1 January, and unused days do not carry over.`,
            left(casual, 'casual and sick leave'),
          ],
          link: leavePage,
        },
    {
      id: 'sick-note',
      group: 'Leave',
      question: 'When do I need a doctor’s note?',
      words: 'medical certificate sick ill hospital document proof attachment',
      text: [
        'For sick leave of three or more days in a row, counting Sundays and holidays in between. Attach it to the leave request.',
      ],
      link: leavePage,
    },
    f.intern
      ? {
          id: 'earned',
          group: 'Leave',
          question: 'Do interns get earned leave?',
          words: 'el privilege annual accrue',
          text: ['No. Interns get 1 day of casual and sick leave a month instead.'],
          link: leavePage,
        }
      : {
          id: 'earned',
          group: 'Leave',
          question: 'How does earned leave work?',
          words: 'el privilege annual accrue month carry forward next year lapse expire probation',
          text: [
            `You earn 1 day for each full month after your probation, up to ${earnedYear} a year. Days you do not use carry over to the next year${mostCarried > 0 ? `, and the balance can grow to ${mostCarried} days at most` : ''}.`,
            left(earned, 'earned leave'),
          ],
          link: leavePage,
        },
    {
      id: 'floating',
      group: 'Leave',
      question: 'What is floating leave?',
      words: 'optional restricted festival religious holiday diwali eid christmas holi',
      text: [
        `${days(floatingYear)} a year for festivals you observe. Days marked floating in the holiday calendar are normal working days unless you take leave for them. Unused floating leave does not carry over.`,
        left(floating, 'floating leave'),
        nextFloating
          ? `The next floating holiday is ${nextFloating.name}, ${longDate(nextFloating.date)}.`
          : '',
      ],
      link: { to: '/calendar', label: 'Open holiday calendar' },
    },
    {
      id: 'half-day',
      group: 'Leave',
      question: 'Can I take half a day off?',
      words: 'half-day morning afternoon first second partial few hours',
      text: [
        `Yes, with ${f.intern ? 'casual or sick leave' : 'casual, sick or earned leave'}. Choose one date and the first or second half. It uses 0.5 days, and you still check in for the half you work.`,
      ],
      link: leavePage,
    },
    {
      id: 'learning-days',
      group: 'Leave',
      question: 'Can I take time off to study?',
      words: 'learning course exam certification training education leave',
      text: [
        `Yes. Learning time off is up to ${days(LEARNING_DAYS_A_QUARTER)} in each quarter of the year.`,
        left(learning, 'learning time off'),
      ],
      link: leavePage,
    },
    !f.intern && {
      id: 'encash',
      group: 'Leave',
      question: 'Can I be paid for unused leave?',
      words: 'encash encashment money cash sell payout el',
      text: [
        'You can ask to be paid for whole days of earned leave after 12 months at the company. An administrator decides.',
        f.tenureMonths < 12
          ? f.joinedOn
            ? `You have worked here for ${f.tenureMonths} full ${f.tenureMonths === 1 ? 'month' : 'months'}, so not yet.`
            : 'Your joining date is not recorded yet. Ask HR to add it.'
          : left(earned, 'earned leave'),
      ],
      link: leavePage,
    },
    {
      id: 'long-weekend',
      group: 'Leave',
      question: 'When is the best time for a long break?',
      words: 'long weekend planner vacation trip travel plan bridge',
      text: [
        'The planner on the Leave page looks at the holidays ahead and your balance, and shows the dates that give the most days off for the least leave.',
      ],
      link: leavePage,
    },
    // ------------------------------------------------------------ holidays
    {
      id: 'next-holiday',
      group: 'Holidays',
      question: 'When is the next holiday?',
      words: 'holidays list public national company off closed calendar upcoming festival',
      text: next
        ? [
            `${next.name}, ${longDate(next.date)}.`,
            holidays('FIXED').length > 1
              ? `After that: ${holidays('FIXED')
                  .slice(1, 4)
                  .map((h) => `${h.name} (${longDate(h.date)})`)
                  .join(', ')}.`
              : '',
          ]
        : ['No holiday is in the calendar yet. HR adds them.'],
      link: { to: '/calendar', label: 'Open holiday calendar' },
    },
    // ------------------------------------------------------------ attendance
    {
      id: 'hours',
      group: 'Attendance',
      question: 'What are the working hours?',
      words: 'office time timing start end shift saturday sunday lunch break week days',
      text: [
        `${clock(start)} to ${clock(end)}, Monday to Saturday. Sundays and holidays are off. ${lunch} minutes for lunch are taken off the time you worked.`,
      ],
      link: attendancePage,
    },
    {
      id: 'late',
      group: 'Attendance',
      question: 'What happens if I am late?',
      words: 'late arrival traffic delay half day absent cut salary grace mark',
      text: [
        `A check-in from ${clock(late)} on is marked late. After ${review}, HR decides whether the day is a half day off, a full day off, or only late, and you can write down what happened.`,
        'If HR approved a later start for that day, the times move with it. None of this takes days from your leave.',
      ],
      link: attendancePage,
    },
    {
      id: 'later-start',
      group: 'Attendance',
      question: 'Can I start later one day?',
      words: 'flexible flex start appointment shift timing come late permission',
      text: [
        'Yes. Ask for a flexible start from the Attendance page, or from Request on a phone, for a start between 9:00 am and 10:30 am. It counts once an administrator approves it.',
      ],
      link: attendancePage,
    },
    {
      id: 'check-in',
      group: 'Attendance',
      question: 'Why can’t I check in?',
      words:
        'checkin punch gps location wifi wi-fi network office distance error not working fails',
      text: [
        `You need to be on the office Wi-Fi, or within ${metres} metres of the office with location allowed in your browser. If location is weak indoors, the office Wi-Fi is the surest way.`,
        'You cannot check in on a company holiday. If it still fails, ask HR and send an attendance correction so the day is not lost.',
      ],
      link: attendancePage,
    },
    {
      id: 'forgot',
      group: 'Attendance',
      question: 'I forgot to check in or out. What now?',
      words: 'forget missed correction wrong time fix attendance punch checkout checkin',
      text: [
        'If you are still at work, check in or out now. Otherwise open Attendance and ask for a correction, with the right time and a reason. An administrator decides.',
        'A month that has been closed for payroll can no longer be corrected, so do it soon.',
      ],
      link: attendancePage,
    },
    {
      id: 'half-day-hours',
      group: 'Attendance',
      question: 'How long do I have to work for a full day?',
      words: 'hours minimum short shift half day early leave count',
      text: [
        `A day with less than ${POLICY.halfDayMinNetMinutes / 60} hours of work, after lunch is taken off, counts as a half day.`,
      ],
      link: attendancePage,
    },
    {
      id: 'step-out',
      group: 'Attendance',
      question: 'What if I go out during the day?',
      words: 'step out temporary exit errand client visit leave office return bank',
      text: [
        'Use Out of office when you leave and again when you are back, so HR knows where you are.',
      ],
      link: { to: '/out', label: 'Open out of office' },
    },
    // ------------------------------------------------------------ work from home
    f.wfhEnabled
      ? {
          id: 'wfh',
          group: 'Work from home',
          question: 'How often can I work from home?',
          words: 'wfh remote home days limit month allowed cap',
          text: [
            `Up to ${days(wfhCap)} in a month. This month you have asked for ${days(f.wfhThisMonth)}, so ${days(Math.max(0, wfhCap - f.wfhThisMonth))} ${wfhCap - f.wfhThisMonth === 1 ? 'is' : 'are'} left. HR can allow an exception.`,
            'Check in and out as usual on those days: without a check-in the day counts as absent.',
          ],
          link: wfhPage,
        }
      : {
          id: 'wfh',
          group: 'Work from home',
          question: 'Can I work from home?',
          words: 'wfh remote home days limit month allowed permission enable',
          text: [
            'Working from home is not turned on for you. An administrator can turn it on for your account.',
          ],
        },
    f.wfhEnabled && {
      id: 'wfh-notice',
      group: 'Work from home',
      question: 'How early do I ask to work from home?',
      words: 'wfh remote notice 24 hours emergency same day today tomorrow advance',
      text: [
        'At least 24 hours before the day begins. If something unexpected happens, choose the emergency option on the same day.',
      ],
      link: wfhPage,
    },
    // ------------------------------------------------------------ pay and benefits
    {
      id: 'payslip',
      group: 'Pay and benefits',
      question: 'Where is my payslip?',
      words: 'salary slip pay wages download pdf month',
      text: [
        'In My documents, once it has been published. Only you and the Super Admins can open it, and you get a notification when a new one is there.',
      ],
      link: { to: '/documents', label: 'Open my documents' },
    },
    {
      id: 'learning-budget',
      group: 'Pay and benefits',
      question: 'Does the company pay for courses?',
      words: 'learning budget allowance training certificate reimbursement claim education money',
      text: [
        `Yes, up to ${rupees(LEARNING_BUDGET)} in a calendar year. Send the claim with its receipt from your profile, and an administrator decides.`,
        `You have ${rupees(f.learningLeft)} left this year.`,
      ],
      link: { to: '/profile', label: 'Open my profile' },
    },
    {
      id: 'birthday',
      group: 'Pay and benefits',
      question: 'Do I get anything on my birthday?',
      words: 'birthday pass early leave gift',
      text: ['Yes. You can leave 2 hours early that day. The pass appears in HRMS on the day.'],
    },
    // ------------------------------------------------------------ about me
    {
      id: 'manager',
      group: 'You and HRMS',
      question: 'Who is my manager?',
      words: 'reporting boss lead supervisor report to',
      text: [
        f.manager ? `${f.manager}.` : 'No reporting manager is recorded for you. HR can add one.',
      ],
      link: { to: '/profile', label: 'Open my profile' },
    },
    !f.intern && {
      id: 'probation',
      group: 'You and HRMS',
      question: 'When does my probation end?',
      words: 'confirmation confirmed permanent joining date trial',
      text: [
        f.probationEnd
          ? `${f.probationEnd.slice(0, 10) < f.today ? 'It ended on' : 'It ends on'} ${longDate(f.probationEnd)}.`
          : 'No probation date is recorded for you, so earned leave is counted from your joining date.',
      ],
      link: { to: '/profile', label: 'Open my profile' },
    },
    {
      id: 'details',
      group: 'You and HRMS',
      question: 'How do I change my details?',
      words: 'phone number photo address name email joining date update edit profile',
      text: [
        'You can change your phone number and photo in your profile. For anything else, such as your name or joining date, ask HR.',
      ],
      link: { to: '/profile', label: 'Open my profile' },
    },
    {
      id: 'alerts',
      group: 'You and HRMS',
      question: 'Can HRMS alert me on my phone?',
      words: 'notification notifications push alert mobile iphone android ping remind',
      text: [
        'Yes. Open Notifications on your phone and turn on phone alerts. On an iPhone, add HRMS to the Home Screen first and open it from there.',
      ],
      link: { to: '/notifications', label: 'Open notifications' },
    },
    {
      id: 'speak-up',
      group: 'You and HRMS',
      question: 'How do I report a problem in confidence?',
      words:
        'grievance complaint harassment posh bully unsafe anonymous speak up report misconduct',
      text: [
        'Use Speak-Up & Grievance. You can leave your name out, and you get a code to follow what happens.',
      ],
      link: { to: '/grievance', label: 'Open Speak-Up & Grievance' },
    },
    // ------------------------------------------------------------ what HR published
    ...f.policies.map((p) => ({
      id: `policy-${p.id}`,
      group: 'Company policies',
      question: p.title,
      words: p.body.slice(0, 4000),
      text: ['HR published this policy. Open the policy center to read it in full.'],
      link: { to: '/policies', label: 'Open policy center' },
    })),
  ];
  return answers
    .filter((answer): answer is Answer => Boolean(answer))
    .map((answer) => ({ ...answer, text: answer.text.filter(Boolean) }));
}
