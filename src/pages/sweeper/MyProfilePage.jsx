import { UserCheck } from 'lucide-react';
import PageHeader from '../../components/PageHeader.jsx';
import { useAuth } from '../../firebase/AuthContext.jsx';

export default function MyProfilePage() {
  const { currentUser, displayName, activeRole } = useAuth();
  const profile = currentUser?.sweeperProfile;
  const management = currentUser?.management;

  return (
    <div>
      <PageHeader
        title="My Profile"
        subtitle="Your authenticated sweeper profile and municipal management assignment"
      />

      <div className="row g-4">
        <div className="col-12 col-lg-7">
          <div className="cc-card">
            <div className="cc-card-header">
              <h2 className="h6 fw-semibold mb-0 d-inline-flex align-items-center gap-2">
                <UserCheck size={18} className="text-primary" />
                <span>Sweeper Account Details</span>
              </h2>
            </div>
            <div className="cc-card-body">
              <dl className="row mb-0 g-3">
                <dt className="col-sm-4 text-secondary small fw-medium">Full Name</dt>
                <dd className="col-sm-8 fw-semibold mb-0">
                  {profile?.name || displayName || '--'}
                </dd>

                <dt className="col-sm-4 text-secondary small fw-medium">Email Address</dt>
                <dd className="col-sm-8 mb-0">{currentUser?.email || '--'}</dd>

                <dt className="col-sm-4 text-secondary small fw-medium">Account Role</dt>
                <dd className="col-sm-8 mb-0">{activeRole}</dd>

                <dt className="col-sm-4 text-secondary small fw-medium">Sweeper ID</dt>
                <dd className="col-sm-8 cc-mono fw-semibold mb-0">
                  {profile?.sweeperId || '--'}
                </dd>

                <dt className="col-sm-4 text-secondary small fw-medium">Phone Number</dt>
                <dd className="col-sm-8 cc-tabular mb-0">
                  {profile?.phone || '--'}
                </dd>

                <dt className="col-sm-4 text-secondary small fw-medium">Assigned Area</dt>
                <dd className="col-sm-8 mb-0">
                  {profile?.assignedArea || '--'}
                </dd>

                <dt className="col-sm-4 text-secondary small fw-medium">Employment Status</dt>
                <dd className="col-sm-8 mb-0">
                  {profile?.employmentStatus || '--'}
                </dd>

                <dt className="col-sm-4 text-secondary small fw-medium">Management</dt>
                <dd className="col-sm-8 mb-0">
                  {management
                    ? `${management.managementName} (${management.managementId})`
                    : profile?.managementName || '--'}
                </dd>
              </dl>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
