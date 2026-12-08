import { Navigate, Route, Routes } from "react-router-dom";
import Register from "./pages/Register";
import Level from "./pages/Level";
import AdminShell from "./admin/AdminShell";
import AdminHome from "./admin/AdminHome";
import Pending from "./admin/Pending";
import People from "./admin/People";
import PersonDetail from "./admin/PersonDetail";
import AddPerson from "./admin/AddPerson";
import Levels from "./admin/Levels";
import Import from "./admin/Import";
import Sessions from "./admin/Sessions";
import ReviewQueue from "./admin/ReviewQueue";
import Export from "./admin/Export";
import LessonsAdmin from "./admin/LessonsAdmin";
import Lessons from "./pages/Lessons";
import Study from "./pages/Study";
import PortalShell from "./portal/PortalShell";
import ClaimAccount from "./portal/ClaimAccount";
import HouseholdDashboard from "./portal/HouseholdDashboard";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/register" replace />} />
      <Route path="/register" element={<Register />} />
      <Route path="/level" element={<Level />} />
      <Route path="/study" element={<Study />} />
      <Route path="/portal/claim" element={<ClaimAccount />} />
      <Route path="/portal" element={<PortalShell />}>
        <Route index element={<HouseholdDashboard />} />
      </Route>
      <Route path="/lessons" element={<PortalShell />}>
        <Route index element={<Lessons />} />
      </Route>
      <Route path="/admin" element={<AdminShell />}>
        <Route index element={<AdminHome />} />
        <Route path="pending" element={<Pending />} />
        <Route path="people" element={<People />} />
        <Route path="people/new" element={<AddPerson />} />
        <Route path="people/:id" element={<PersonDetail />} />
        <Route path="levels" element={<Levels />} />
        <Route path="import" element={<Import />} />
        <Route path="import/:sessionId/review" element={<ReviewQueue />} />
        <Route path="sessions" element={<Sessions />} />
        <Route path="export" element={<Export />} />
        <Route path="lessons" element={<LessonsAdmin />} />
      </Route>
    </Routes>
  );
}
