import { useUi } from '../lib/ui'
import { Shortcuts } from '../shell/Shortcuts'
import { OwnSheet } from '../screens/OwnData'
import { PersonDrawer } from './PersonDrawer'
import { Invite } from './Invite'
import { TaskDrawer } from './TaskDrawer'
import { NewTask } from './NewTask'
import { MilestoneForm, NewProject, ProjectTeam } from './NewProject'
import { EventDrawer } from './EventDrawer'
import { NewEvent } from './NewEvent'
import { DeptForm, PositionForm } from './HrForms'
import { CompanyForm, DocAdd, DocSheet, RequestForm, RequestSheet } from './DocForms'
import { ChatGroup, NewChat, Readers } from './ChatForms'
import { FileSheet } from './Viewer'
import { ContractAsk, ContractPdf, ContractReason, ContractRegister, NewContract, ProcessRoles } from './ContractForms'
import { KpiRules, ReportPdf, ReportReturn } from './ReportForms'
import { ScanSplit } from './ScanForms'
import { PasswordReset, RemoveUser, SigninLink } from './AdminForms'
import { HrRequestForm, HrRequestSheet, NewRequest } from './RequestForms'
import { LessonForm } from './TrainingForms'
import { Welcome } from './Welcome'

/** Shows the window that is open right now (one at a time). Reads the store itself, so opening one does not redraw the page. */
export function Dialogs() {
  const { dialog } = useUi()
  if (!dialog) return null
  switch (dialog.kind) {
    case 'shortcuts': return <Shortcuts />
    case 'ownData': return <OwnSheet />
    case 'person': return <PersonDrawer key={dialog.id} id={dialog.id} />
    case 'invite': return <Invite employee={dialog.employee} />
    case 'task': return <TaskDrawer key={dialog.id} id={dialog.id} />
    case 'newTask': return <NewTask defaults={dialog.defaults} />
    case 'editTask': return <NewTask key={dialog.id} id={dialog.id} />
    case 'newProject': return <NewProject />
    case 'projectTeam': return <ProjectTeam key={dialog.id} id={dialog.id} />
    case 'milestone': return <MilestoneForm key={dialog.id ?? 'new'} project={dialog.project} id={dialog.id} />
    case 'event': return <EventDrawer key={dialog.id} id={dialog.id} />
    case 'newEvent': return <NewEvent defaults={dialog.defaults} />
    case 'editEvent': return <NewEvent key={dialog.id} id={dialog.id} />
    case 'dept': return <DeptForm id={dialog.id} company={dialog.company} />
    case 'position': return <PositionForm id={dialog.id} dept={dialog.dept} />
    case 'doc': return <DocSheet key={dialog.id} id={dialog.id} />
    case 'docAdd': return <DocAdd company={dialog.company} />
    case 'docEdit': return <DocAdd key={dialog.id} id={dialog.id} />
    case 'company': return <CompanyForm id={dialog.id} />
    case 'docRequest': return <RequestForm />
    case 'request': return <RequestSheet key={dialog.id} id={dialog.id} office={dialog.office} />
    case 'newRequest': return <NewRequest />
    case 'hrRequestForm': return <HrRequestForm key={dialog.type + (dialog.id ?? '')} type={dialog.type} id={dialog.id} />
    case 'hrRequest': return <HrRequestSheet key={dialog.id} id={dialog.id} />
    case 'newChat': return <NewChat />
    case 'chatGroup': return <ChatGroup key={dialog.id} id={dialog.id} />
    case 'file': return <FileSheet key={dialog.file.id} file={dialog.file} pdf={dialog.pdf} />
    case 'readers': return <Readers key={dialog.id} id={dialog.id} />
    case 'newContract': return <NewContract />
    case 'contractReason': return <ContractReason key={dialog.id + dialog.step} id={dialog.id} step={dialog.step} />
    case 'contractRegister': return <ContractRegister key={dialog.id} id={dialog.id} />
    case 'contractAsk': return <ContractAsk key={dialog.id} id={dialog.id} />
    case 'contractPdf': return <ContractPdf key={dialog.id} id={dialog.id} />
    case 'processRoles': return <ProcessRoles company={dialog.company} />
    case 'reportReturn': return <ReportReturn key={dialog.id} id={dialog.id} />
    case 'reportPdf': return <ReportPdf key={dialog.id} id={dialog.id} />
    case 'kpiRules': return <KpiRules company={dialog.company} />
    case 'scanSplit': return <ScanSplit key={dialog.id} id={dialog.id} ai={dialog.ai} />
    case 'password': return <PasswordReset key={dialog.id} id={dialog.id} />
    case 'signinLink': return <SigninLink key={dialog.url} id={dialog.id} url={dialog.url} />
    case 'removeUser': return <RemoveUser key={dialog.id} id={dialog.id} company={dialog.company} />
    case 'lessonForm': return <LessonForm key={dialog.id ?? 'new'} id={dialog.id} />
    case 'welcome': return <Welcome />
  }
}
