CREATE TABLE IF NOT EXISTS operating_expenses (
  id serial PRIMARY KEY,
  amount numeric(10,2) NOT NULL,
  payment_method varchar(50) NOT NULL,
  description text NOT NULL,
  expense_date timestamp NOT NULL DEFAULT now(),
  pos_transaction_id integer REFERENCES pos_transactions(id),
  created_by_id integer NOT NULL REFERENCES users(id),
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS operating_expenses_expense_date_idx
  ON operating_expenses (expense_date);

CREATE INDEX IF NOT EXISTS operating_expenses_payment_method_idx
  ON operating_expenses (payment_method);

CREATE INDEX IF NOT EXISTS operating_expenses_pos_transaction_idx
  ON operating_expenses (pos_transaction_id);
