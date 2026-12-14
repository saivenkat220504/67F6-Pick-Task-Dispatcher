import { type FormEvent, useState } from 'react';

import { confirmAssistantLog, queryAssistant } from '@/features/assistant/assistantSlice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

export default function AssistantPage() {
  const dispatch = useAppDispatch();
  const { latestProposal, confirmMessage, loading, error } = useAppSelector((s) => s.assistant);
  const [prompt, setPrompt] = useState('');
  const [thinking, setThinking] = useState(false);

  const handleAsk = async (e: FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || thinking) return;
    const text = prompt;
    setPrompt('');
    setThinking(true);
    await Promise.all([
      dispatch(queryAssistant(text)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
    setThinking(false);
  };

  return (
    <div className="dashboard">
      <section className="card">
        <h3>Shift Assistant</h3>
        <form onSubmit={handleAsk} className="row">
          <input
            style={{ flex: 1 }}
            placeholder='e.g. "work status of bina" or "requeue all tasks needing supervisor"'
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <button type="submit" className="btn-primary" disabled={loading || thinking}>
            {thinking ? 'Thinking...' : loading ? 'Asking...' : 'Ask Assistant'}
          </button>
        </form>
        <div className="row" style={{ marginTop: '-4px' }}>
          <button type="button" onClick={() => setPrompt('work status of bina')}>
            work status of bina
          </button>
          <button
            type="button"
            onClick={() => setPrompt('requeue all tasks needing supervisor')}
          >
            requeue all tasks needing supervisor
          </button>
        </div>
        {error && <p className="error">{error}</p>}

        {thinking && (
          <div className="proposal-box">
            <strong>Thinking...</strong>
          </div>
        )}

        {!thinking && confirmMessage && (
          <div className="proposal-box" style={{ borderColor: '#86efac', background: '#f0fdf4' }}>
            <strong>{confirmMessage}</strong>
          </div>
        )}

        {!thinking && latestProposal && (
          <div className="proposal-box">
            <p style={{ margin: '0 0 8px', whiteSpace: 'pre-line' }}>
              <strong>Proposal:</strong> {latestProposal.proposal_summary}
            </p>
            {latestProposal.proposed_action.action_type !== 'NONE' &&
              latestProposal.status === 'PROPOSED' && (
                <button
                  type="button"
                  className="btn-confirm"
                  disabled={loading}
                  onClick={() => dispatch(confirmAssistantLog(latestProposal.log_id))}
                >
                  Confirm & Execute
                </button>
              )}
          </div>
        )}
      </section>
    </div>
  );
}
