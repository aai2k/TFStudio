//! Commands that compute what the open design does to light.

use crate::admittance_view::{AdmittanceRequest, AdmittanceView};
use crate::color_view::{ColorRequest, ColorView};
use crate::commands::design::AppState;
use crate::delay_view::{DelayRequest, DelayView};
use crate::ellipsometry_view::{EllipsometryRequest, EllipsometryView};
use crate::error::AppError;
use crate::field_view::{FieldRequest, FieldView};
use crate::spectrum_view::{SpectrumRequest, SpectrumView};
use tauri::State;

/// R, T and A of the open design over a wavelength range at the angles asked for.
///
/// The design is copied out of the session first, so an edit made while a long
/// spectrum is computing is not held up and the answer is for the design as it was
/// when asked.
#[tauri::command]
pub async fn optical_spectrum(
    request: SpectrumRequest,
    state: State<'_, AppState>,
) -> Result<SpectrumView, AppError> {
    let design = state.session().design().ok_or(AppError::NoDesign)?;
    SpectrumView::compute(&design, &request)
}

/// Phase, group delay, GDD, TOD and CDC of one coating of the open design over a
/// wavelength range, for the Group Delay window. Copies the design out first, as
/// [`optical_spectrum`] does.
#[tauri::command]
pub async fn delay_spectrum(
    request: DelayRequest,
    state: State<'_, AppState>,
) -> Result<DelayView, AppError> {
    let design = state.session().design().ok_or(AppError::NoDesign)?;
    DelayView::compute(&design, &request)
}

/// The colour of the open design at each angle asked for, with the spectrum locus and
/// the Planckian locus the diagrams are drawn from, for the Color Evaluation window.
/// Copies the design out first, as [`optical_spectrum`] does.
#[tauri::command]
pub async fn color_report(
    request: ColorRequest,
    state: State<'_, AppState>,
) -> Result<ColorView, AppError> {
    let design = state.session().design().ok_or(AppError::NoDesign)?;
    ColorView::compute(&design, &request)
}

/// The admittance loci of one coating of the open design and the table of their
/// boundaries, for the Admittance Diagram window; none where that coating has no layer.
/// Copies the design out first, as [`optical_spectrum`] does.
#[tauri::command]
pub async fn admittance_diagram(
    request: AdmittanceRequest,
    state: State<'_, AppState>,
) -> Result<Option<AdmittanceView>, AppError> {
    let design = state.session().design().ok_or(AppError::NoDesign)?;
    AdmittanceView::compute(&design, &request)
}

/// Psi and Delta of one coating of the open design against wavelength or against angle,
/// for the Ellipsometry window. Copies the design out first, as [`optical_spectrum`] does.
#[tauri::command]
pub async fn ellipsometry(
    request: EllipsometryRequest,
    state: State<'_, AppState>,
) -> Result<EllipsometryView, AppError> {
    let design = state.session().design().ok_or(AppError::NoDesign)?;
    EllipsometryView::compute(&design, &request)
}

/// The electric field through one coating of the open design at one wavelength and
/// angle, for the Electric Field window; none where that coating has no layer. Copies
/// the design out first, as [`optical_spectrum`] does.
#[tauri::command]
pub async fn electric_field(
    request: FieldRequest,
    state: State<'_, AppState>,
) -> Result<Option<FieldView>, AppError> {
    let design = state.session().design().ok_or(AppError::NoDesign)?;
    FieldView::compute(&design, &request)
}
