import { sql } from '@/lib/db';
import { stampFmt } from '@/lib/dates';
import ConfirmButton from './ConfirmButton';
import Popup from './Popup';
import PasswordInput from './PasswordInput';
import SubmitButton from './SubmitButton';
import { addStaff, editStaff, changeStaff, setPrices, savePackage } from './staff-actions';
import { ITEMS, getPackages } from '@/lib/prices';
import { rs } from '@/lib/config';

// Owners only (page.js checks), the Settings tab: prices, combo packages, and who can log in to the admin (add / edit / disable them).
// Each section is one line that opens in a popup; ?open=prices|packages|staff|add opens one (every form posts back to its own section).
export default async function Staff({ me, open }) {
  const [priceRows, staff, packages] = await Promise.all([ // side by side: each query is a round trip to the database
    sql`select * from prices`,
    sql`select id, username, name, role, env_owner, active, created_at, coalesce(locked_until > now(), false) as locked
      from admins order by active desc, role, lower(name)`,
    getPackages(),
  ]);
  const prices = Object.fromEntries(priceRows.map((p) => [p.item, p]));
  const Back = ({ to }) => <input type="hidden" name="back" value={`/admin?tab=staff&open=${to}`} />;
  const off = staff.filter((a) => !a.active).length;
  const Change = ({ a, set, label, confirm, danger }) => (
    <form action={changeStaff}>
      <Back to="staff" /><input type="hidden" name="id" value={a.id} /><input type="hidden" name="set" value={set} />
      {confirm ? <ConfirmButton className={`btn small ghost${danger ? ' danger' : ''}`} message={confirm}>{label}</ConfirmButton>
        : <button className="btn small ghost">{label}</button>}
    </form>
  );

  // a one-line row that opens the section in a popup; ?open=<id> opens it on load (each form posts back to its section)
  const Section = ({ id, title, note, children }) => (
    <Popup className="fold-sum" open={open === id} title={title} close="Close" label={<>
      <span className="admin-h">{title}</span>{note && <span className="muted">{note}</span>}
    </>}>{children}</Popup>
  );

  // Add Package and Edit share these; p = id prefix, k = the package being edited
  const court = prices.pickleball?.amount;
  const PackageFields = ({ p, k }) => (
    <>
      {k && <input type="hidden" name="id" value={k.id} />}
      <label htmlFor={`${p}-name`}>Name</label>
      <input id={`${p}-name`} name="name" required maxLength={60} defaultValue={k?.name} autoComplete="off" placeholder="e.g. Couple Package…" />
      <label htmlFor={`${p}-food`}>Food included <span className="muted">(optional)</span></label>
      <textarea id={`${p}-food`} name="food" maxLength={200} rows={5} defaultValue={k?.food} placeholder="e.g. 2 plates momo, 2 soft drinks…" />
      <label htmlFor={`${p}-price`}>Price <span className="muted">· Rs, court and food</span></label>
      <input id={`${p}-price`} name="price" required inputMode="numeric" spellCheck={false} defaultValue={k?.price ?? ''} placeholder="e.g. 2400…"
        aria-describedby={`${p}-price-hint`} />
      <small id={`${p}-price-hint`} className="muted hint">Always 1 hour on either court{court ? ` (court alone is ${rs(court)})` : ''}. Never discounted.</small>
      <label className="check"><input type="checkbox" name="on_sale" defaultChecked={k?.on_sale ?? true} /> On sale</label>
    </>
  );

  // Add Staff and Edit share these; p = id prefix (one Edit popup per row), a = the account being edited
  const Fields = ({ p, a }) => (
    <>
      <label htmlFor={`${p}-name`}>Name</label>
      <input id={`${p}-name`} name="name" required maxLength={60} defaultValue={a?.name} autoComplete="off" />
      <label htmlFor={`${p}-username`}>Username</label>
      <input id={`${p}-username`} name="username" required pattern="[a-zA-Z0-9._\-]{3,32}" defaultValue={a?.username} autoComplete="off"
        autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-describedby={`${p}-username-hint`} />
      <small id={`${p}-username-hint`} className="muted hint">3-32 letters, numbers, dots, dashes or underscores. Used to log in.</small>
      <label htmlFor={`${p}-password`}>{a ? <>New password <span className="muted">(optional)</span></> : 'Password'}</label>
      <PasswordInput id={`${p}-password`} name="password" required={!a} minLength={8} autoComplete="new-password"
        aria-describedby={a ? `${p}-password-hint` : undefined} />
      {a && <small id={`${p}-password-hint`} className="muted hint">
        Leave blank to keep the current one. A new password logs {a.id === me.id ? 'your other devices' : 'them'} out.
      </small>}
    </>
  );

  return (
    <div className="fold-list">
      <Section id="prices" title="Prices">
        <form action={setPrices} className="form" autoComplete="off">
          <Back to="prices" />
          {Object.entries(ITEMS).map(([k, { label, unit }]) => (
            <div key={k}>
              <label htmlFor={`p-${k}`}>{label} <span className="muted">· Rs per {unit}</span></label>
              <input id={`p-${k}`} name={k} required inputMode="numeric" spellCheck={false} placeholder={unit === 'hour' ? 'e.g. 1500…' : 'e.g. 50…'}
                defaultValue={prices[k]?.amount ?? ''} aria-describedby={prices[k]?.updated_by ? `p-${k}-hint` : undefined} />
              {prices[k]?.updated_by && <small id={`p-${k}-hint`} className="muted hint">
                Changed {stampFmt.format(new Date(prices[k].updated_at))} by {prices[k].updated_by}
              </small>}
            </div>
          ))}
          <small className="muted hint">New prices apply to new bookings and water from now on. Existing bookings keep the price they were made at.</small>
          <SubmitButton className="btn" pendingLabel="Saving…">Save Prices</SubmitButton>
        </form>
      </Section>

      <Section id="packages" title="Combo Packages">
        {packages.length > 0 && <ul className="requests">
          {packages.map((k) => (
            <li key={k.id} className="request staff-row">
              <div className="request-who">
                <strong className="clip">{k.name}</strong>
                <span><b>{rs(k.price)}</b> <span className="muted">· 1 hour, either court</span></span>
                {k.food && <span className="muted">{k.food}</span>}
                {k.updated_by && <small className="age">Changed {stampFmt.format(new Date(k.updated_at))} by {k.updated_by}</small>}
              </div>
              <div className="staff-badges">
                <span className={`status ${k.on_sale ? 'approved' : 'disabled'}`}>{k.on_sale ? 'On sale' : 'Off sale'}</span>
              </div>
              <div className="actions">
                <Popup className="btn small ghost" label="Edit" title="Edit Package">
                  <form action={savePackage} className="form" autoComplete="off">
                    <Back to="packages" />
                    <PackageFields p={`k${k.id}`} k={k} />
                    <SubmitButton className="btn" pendingLabel="Saving…">Save Package</SubmitButton>
                  </form>
                </Popup>
              </div>
            </li>
          ))}
        </ul>}
        {!packages.length && <p className="muted">None yet. A package is 1 hour of court plus food, for one price.</p>}
        <Popup className="btn" label="+ Add Package" title="Add Package">
          <form action={savePackage} className="form" autoComplete="off">
            <Back to="packages" />
            <PackageFields p="k" />
            <SubmitButton className="btn" pendingLabel="Adding…">Add Package</SubmitButton>
          </form>
        </Popup>
      </Section>

      <Section id="staff" title="Staff" note={`${staff.length - off} active${off > 0 ? ` · ${off} disabled` : ''}`}>
        <ul className="requests">
          {staff.map((a) => (
            <li key={a.id} className="request staff-row">
              <div className="request-who">
                <strong className="clip">{a.name}{a.id === me.id && <span className="muted"> (you)</span>}{a.env_owner && <span className="muted"> · permanent</span>}</strong>
                <span className="muted clip" translate="no">@{a.username}</span>
                <small className="age">Added {stampFmt.format(new Date(a.created_at))}</small>
              </div>
              <div className="staff-badges">
                <span className={`status ${a.active ? 'approved' : 'disabled'}`}>{a.role === 'owner' ? 'Owner' : 'Staff'}</span>
                {!a.active && <span className="status disabled">Disabled</span>}
                {a.locked && <span className="status pending">Locked 15&nbsp;min</span>}
              </div>
              <div className="actions">
                {a.env_owner ? <small className="muted">Permanent owner, set by ADMIN_USERNAME and ADMIN_PASSWORD in the environment settings.</small> : (
                  <Popup className="btn small ghost" label="Edit" title="Edit Staff">
                    <form action={editStaff} className="form" autoComplete="off">
                      <Back to="staff" /><input type="hidden" name="id" value={a.id} />
                      <Fields p={`e${a.id}`} a={a} />
                      <SubmitButton className="btn" pendingLabel="Saving…">Save Changes</SubmitButton>
                    </form>
                  </Popup>
                )}
                {a.id !== me.id && !a.env_owner && a.active && (a.role === 'owner'
                  ? <Change a={a} set="staff" label="Make Staff" />
                  : <Change a={a} set="owner" label="Make Owner" confirm={`Make ${a.name} an owner? Owners can add, edit and disable staff.`} />)}
                {a.id !== me.id && !a.env_owner && (a.active
                  ? <Change a={a} set="disable" label="Disable" danger confirm={`Disable ${a.name}? They’re logged out and can’t log in until you enable them.`} />
                  : <Change a={a} set="enable" label="Enable" />)}
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="add" title="Add Staff">
        <form action={addStaff} className="form" autoComplete="off">
          <Back to="add" />
          <Fields p="s" />
          <label htmlFor="s-role">Role</label>
          <select id="s-role" name="role" defaultValue="staff">
            <option value="staff">Staff: bookings and payments</option>
            <option value="owner">Owner: also manages staff</option>
          </select>
          <SubmitButton className="btn" pendingLabel="Adding…">Add Staff</SubmitButton>
        </form>
      </Section>
    </div>
  );
}
