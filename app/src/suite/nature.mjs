// What kind of statement a screen of the two piezoionic techniques makes: a toy, numbers read from a recording, a calculation
// of a physical model, or a model fitted to a recording. Worked out from the calculation, so results saved earlier show it too.
export const NATURE = {
  toy: ['toy', 'A toy to learn with: round numbers, no gel, no physics engine. Nothing of it is saved or used by a calculation.'],
  recording: ['recording analysis', 'Read or fitted from your recording. A fitted curve describes the voltage; it does not show which process makes it.'],
  simulation: ['physical simulation', 'Calculated from the inputs of a model, not measured. What moves the voltage in the model need not move it in your gel.'],
  fit: ['model fitted to a recording', 'Inputs of the physical model changed until it follows your recording. They are values of the model; another model can fit as well with others.'],
  both: ['recording beside a simulation', 'A measured curve beside a calculated one. A small difference does not prove the model.'],
};
const FITS = ['sim-mech', 'sim-volt'];
export const natureOf = wf => (!wf ? null : wf.tech === 'piezo' ? 'recording' : wf.tech !== 'sim' ? null : wf.compares ? 'both' : FITS.includes(wf.id) ? 'fit' : 'simulation');
