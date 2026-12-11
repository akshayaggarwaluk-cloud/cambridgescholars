import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { PageBreadcrumb } from "@/components/layout/PageBreadcrumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, ArrowRight, Send, Upload, CheckCircle2 } from "lucide-react";
import { submitProposal, ProposalValidationError, type ProposalAuthor } from "@/services/cspApi";

const TOTAL_STEPS = 7;
const DUPLICATE_EMAIL_ERROR = "This email address has already been used by another author in this submission";
const ACADEMIC_QUALIFICATION_MAX = 200;
const BIOGRAPHY_MAX = 500;
// Combined length of the proposed title and subtitle, spaces included.
const TITLE_SUBTITLE_MAX = 100;
const AUTHOR_TITLES = ["Dr", "Prof", "Mr", "Ms", "Mrs"];
// Step holding the co-author question and co-author details (after Type of Book).
const COAUTHOR_STEP = 3;
// Largest file accepted for sample chapters, supporting files and the manuscript.
const MAX_UPLOAD_BYTES = 2 * 1024 ** 3;
const MAX_UPLOAD_LABEL = "2 GB";

/** Splits a selection into files within the size limit and a message naming the rest. */
const checkFileSizes = (files: File[]): { accepted: File[]; error: string } => {
  const tooLarge = files.filter((f) => f.size > MAX_UPLOAD_BYTES);
  if (tooLarge.length === 0) return { accepted: files, error: "" };
  const names = tooLarge.map((f) => `"${f.name}"`).join(", ");
  return {
    accepted: files.filter((f) => f.size <= MAX_UPLOAD_BYTES),
    error: `${names} ${tooLarge.length === 1 ? "is" : "are"} larger than ${MAX_UPLOAD_LABEL} and ${
      tooLarge.length === 1 ? "was" : "were"
    } not added.`,
  };
};

const SubmitProposal = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [showDisclaimer, setShowDisclaimer] = useState(true);
  const [currentStep, setCurrentStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [aiDeclaration, setAiDeclaration] = useState(false);
  const [aiDeclarationError, setAiDeclarationError] = useState("");
  const [referenceNumber, setReferenceNumber] = useState<string>("");
  const [hasCoAuthors, setHasCoAuthors] = useState<string>("");
  const [coAuthorCount, setCoAuthorCount] = useState("1");
  const [bookType, setBookType] = useState("");
  const [manuscriptStage, setManuscriptStage] = useState("");
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [coAuthorCvFiles, setCoAuthorCvFiles] = useState<Record<number, File | null>>({});
  const [sampleFiles, setSampleFiles] = useState<File[]>([]);
  const [supportingFiles, setSupportingFiles] = useState<File[]>([]);
  const [completeManuscriptFile, setCompleteManuscriptFile] = useState<File | null>(null);
  const [completeManuscriptConfirmed, setCompleteManuscriptConfirmed] = useState(false);
  const [country, setCountry] = useState("");
  const [formData, setFormData] = useState<Record<string, string>>({});
  const [coAuthorRoles, setCoAuthorRoles] = useState<Record<number, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const clearError = (key: string) => {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const updateField = (key: string, value: string) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    clearError(key);
  };

  const validateField = (key: string, value: string, type: string): string => {
    const v = (value || "").trim();
    if (!v) return "This field is required.";
    if (type === "email") {
      const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRe.test(v)) return "Please enter a valid email address.";
      if (v.length > 255) return "Email must be 255 characters or fewer.";
    } else if (type === "tel") {
      const phoneRe = /^\+?[0-9\s\-()]{7,20}$/;
      if (!phoneRe.test(v)) return "Please enter a valid phone number (digits only, 7–20 chars).";
    } else if (type === "number") {
      if (!/^\d+$/.test(v)) return "Please enter digits only.";
      if (key === "wordCount" && parseInt(v, 10) > 200000) {
        return "Estimated word count must be 200,000 or fewer.";
      }
    } else if (type === "date") {
      if (Number.isNaN(Date.parse(v))) return "Please enter a valid date.";
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const entered = new Date(v + "T00:00:00");
      if (entered < today) return "The submission date cannot be in the past.";
    } else {
      if (v.length > 2000) return "Input is too long.";
    }
    return "";
  };

  const progress = Math.round((currentStep / TOTAL_STEPS) * 100);

  // A monograph only takes co-authors; an edited collection takes editors,
  // contributors or translators. Until a type is chosen, all four are offered.
  const coAuthorRoleOptions =
    bookType === "monograph"
      ? ["Co-authors"]
      : bookType === "edited"
        ? ["Editors", "Contributors", "Translators"]
        : ["Co-authors", "Editors", "Contributors", "Translators"];
  const coAuthorGroupLabel = coAuthorRoleOptions.join(" / ");

  const titleLength = (formData.proposedTitle || "").length;
  const subtitleLength = (formData.proposedSubtitle || "").length;
  const titleSubtitleLength = titleLength + subtitleLength;

  const stepFieldSpecs: Record<number, Array<{ key: string; type: string }>> = {
    1: [
      { key: "fullName", type: "text" },
      { key: "email", type: "email" },
      { key: "phone", type: "tel" },
      { key: "institution", type: "text" },
      { key: "position", type: "text" },
    ],
    2: [
      { key: "state", type: "text" },
      { key: "city", type: "text" },
      { key: "address", type: "text" },
      { key: "zip", type: "text" },
    ],
    3: [
      { key: "proposedTitle", type: "text" },
      { key: "primarySubject", type: "text" },
    ],
    4: [
      { key: "briefSummary", type: "text" },
      { key: "keyFeatures", type: "text" },
      { key: "tableOfContents", type: "text" },
      { key: "audience", type: "text" },
      { key: "wordCount", type: "number" },
      { key: "illustrations", type: "number" },
      { key: "languages", type: "text" },
    ],
    5: [
      { key: "competingTitles", type: "text" },
      { key: "uniqueContribution", type: "text" },
      { key: "primaryMarket", type: "text" },
      { key: "recommendedReviewers", type: "text" },
      { key: "conferences", type: "text" },
      { key: "promotionalChannels", type: "text" },
    ],
    6: [{ key: "submissionDate", type: "date" }],
    7: [
      { key: "additionalNotes", type: "text" },
      { key: "permissions", type: "text" },
    ],
  };

  const validateCurrentStep = (): boolean => {
    const specs = stepFieldSpecs[currentStep] || [];
    const newErrors: Record<string, string> = {};
    specs.forEach(({ key, type }) => {
      const err = validateField(key, formData[key] || "", type);
      if (err) newErrors[key] = err;
    });
    if (currentStep === 1) Object.assign(newErrors, validateAuthorProfile(""));
    if (currentStep === 1 && !cvFile) {
      newErrors.cv = "Please upload your CV.";
    }
    if (currentStep === 2 && !country) {
      newErrors.country = "Please select a country.";
    }
    if (currentStep === 3 && titleSubtitleLength > TITLE_SUBTITLE_MAX) {
      newErrors.proposedSubtitle = `Title and subtitle together must be ${TITLE_SUBTITLE_MAX} characters or fewer (currently ${titleSubtitleLength}).`;
    }
    if (currentStep === 3 && !bookType) {
      newErrors.bookType = "Please select the type of book.";
    }
    if (currentStep === COAUTHOR_STEP && !hasCoAuthors) {
      newErrors.hasCoAuthors = "Please select Yes or No.";
    }
    if (currentStep === COAUTHOR_STEP) Object.assign(newErrors, validateCoAuthors());
    setErrors((prev) => ({ ...prev, ...newErrors }));
    return Object.keys(newErrors).length === 0;
  };

  // Co-author name, email (unique across all authors) and CV. A single name is
  // fine — the backend treats lastName as optional.
  const validateCoAuthors = (): Record<string, string> => {
    const newErrors: Record<string, string> = {};
    if (hasCoAuthors !== "yes") return newErrors;
    const count = parseInt(coAuthorCount) || 1;
    const seenEmails = new Set([(formData.email || "").trim().toLowerCase()].filter(Boolean));
    for (let i = 0; i < count; i++) {
      if (bookType === "edited" && !coAuthorRoleOptions.some((r) => r.toLowerCase() === coAuthorRoles[i])) {
        newErrors[`coauthor-${i}-role`] = "Please select a role.";
      }
      const nameErr = validateField(`coauthor-${i}-name`, formData[`coauthor-${i}-name`] || "", "text");
      if (nameErr) newErrors[`coauthor-${i}-name`] = nameErr;
      const email = (formData[`coauthor-${i}-email`] || "").trim().toLowerCase();
      const emailErr = validateField(`coauthor-${i}-email`, email, "email");
      if (emailErr) newErrors[`coauthor-${i}-email`] = emailErr;
      else if (seenEmails.has(email)) newErrors[`coauthor-${i}-email`] = DUPLICATE_EMAIL_ERROR;
      if (email) seenEmails.add(email);
      if (!coAuthorCvFiles[i]) newErrors[`coauthor-${i}-cv`] = "CV file required";
      Object.assign(newErrors, validateAuthorProfile(`coauthor-${i}-`));
      // Affiliation is optional for co-authors.
    }
    return newErrors;
  };

  // Academic qualification and biography, required for every author. `prefix`
  // is "" for the lead author and "coauthor-N-" for co-authors.
  const validateAuthorProfile = (prefix: string): Record<string, string> => {
    const newErrors: Record<string, string> = {};
    const qualification = (formData[`${prefix}academicQualification`] || "").trim();
    if (!qualification) newErrors[`${prefix}academicQualification`] = "Academic qualification required";
    else if (qualification.length > ACADEMIC_QUALIFICATION_MAX)
      newErrors[`${prefix}academicQualification`] = `Academic qualification max ${ACADEMIC_QUALIFICATION_MAX} chars`;
    const biography = (formData[`${prefix}biography`] || "").trim();
    if (!biography) newErrors[`${prefix}biography`] = "Biography required";
    else if (biography.length > BIOGRAPHY_MAX) newErrors[`${prefix}biography`] = `Biography max ${BIOGRAPHY_MAX} chars`;
    return newErrors;
  };

  const renderAuthorProfileFields = (prefix: string) => (
    <>
      <FieldInput
        label="Academic Qualification"
        required
        placeholder="e.g. PhD, University of Edinburgh; FRSA"
        maxLength={ACADEMIC_QUALIFICATION_MAX}
        showCount
        value={formData[`${prefix}academicQualification`] || ""}
        onChange={(v) => updateField(`${prefix}academicQualification`, v)}
        error={errors[`${prefix}academicQualification`]}
      />
      <FieldTextarea
        label="Biography"
        required
        rows={4}
        placeholder="Professional biography paragraph"
        maxLength={BIOGRAPHY_MAX}
        showCount
        value={formData[`${prefix}biography`] || ""}
        onChange={(v) => updateField(`${prefix}biography`, v)}
        error={errors[`${prefix}biography`]}
      />
    </>
  );

  // Optional honorific. Radix Select can't hold "", so "none" stands in for blank.
  const renderTitleField = (key: string) => (
    <div className="space-y-1">
      <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
        Title
      </Label>
      <Select value={formData[key] || "none"} onValueChange={(v) => updateField(key, v === "none" ? "" : v)}>
        <SelectTrigger className="max-w-[200px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">—</SelectItem>
          {AUTHOR_TITLES.map((t) => (
            <SelectItem key={t} value={t}>
              {t}.
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  // Maps API error keys (authors[0].cv, authors[2].email, …) onto form fields.
  const mapApiErrorKey = (key: string): string | null => {
    const m = key.match(/^authors\[(\d+)\]\.(cv|email|academicQualification|biography)$/);
    if (!m) return null;
    const idx = parseInt(m[1], 10);
    if (idx === 0) return m[2];
    return `coauthor-${idx - 1}-${m[2]}`;
  };

  const handleNext = () => {
    if (!validateCurrentStep()) {
      toast({
        title: "Please complete the required fields",
        description: "Some entries are missing or invalid.",
        variant: "destructive",
      });
      return;
    }
    if (currentStep < TOTAL_STEPS) {
      setCurrentStep(currentStep + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handlePrevious = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleSubmit = async () => {
    if (!validateCurrentStep()) {
      toast({
        title: "Please complete the required fields",
        description: "Some entries are missing or invalid.",
        variant: "destructive",
      });
      return;
    }
    if (!aiDeclaration) {
      setAiDeclarationError("Please confirm your declaration before submitting.");
      return;
    }
    setAiDeclarationError("");
    if (!cvFile) {
      toast({ title: "CV is required", description: "Please upload your CV in Step 1.", variant: "destructive" });
      setCurrentStep(1);
      return;
    }
    const coAuthorErrors = validateCoAuthors();
    if (Object.keys(coAuthorErrors).length > 0) {
      setErrors((prev) => ({ ...prev, ...coAuthorErrors }));
      toast({ title: "Co-author details incomplete", description: `Please check the co-author details and CVs in Step ${COAUTHOR_STEP}.`, variant: "destructive" });
      setCurrentStep(COAUTHOR_STEP);
      return;
    }
    if (sampleFiles.length === 0) {
      toast({ title: "Sample chapter required", description: "Please upload at least one sample chapter.", variant: "destructive" });
      return;
    }
    const oversized = [...sampleFiles, ...supportingFiles, ...(completeManuscriptFile ? [completeManuscriptFile] : [])].some(
      (f) => f.size > MAX_UPLOAD_BYTES,
    );
    if (oversized) {
      toast({ title: "File too large", description: `Each file must be ${MAX_UPLOAD_LABEL} or smaller.`, variant: "destructive" });
      return;
    }

    // Build authors array
    const splitName = (full: string): { firstName: string; lastName: string } => {
      const parts = (full || "").trim().split(/\s+/);
      if (parts.length <= 1) return { firstName: parts[0] || "", lastName: "" };
      return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
    };

    const primary = splitName(formData.fullName || "");
    const authors: ProposalAuthor[] = [
      {
        role: "author",
        title: formData.title || undefined,
        firstName: primary.firstName,
        lastName: primary.lastName,
        email: formData.email || "",
        phone: formData.phone,
        position: formData.position,
        institution: formData.institution,
        country: country || formData.country,
        academicQualification: (formData.academicQualification || "").trim(),
        biography: (formData.biography || "").trim(),
      },
    ];
    if (hasCoAuthors === "yes") {
      const count = parseInt(coAuthorCount) || 1;
      for (let i = 0; i < count; i++) {
        const n = splitName(formData[`coauthor-${i}-name`] || "");
        const role = (bookType === "monograph" ? "co-author" : (coAuthorRoles[i] || "co-author").replace(/s$/, "")) as ProposalAuthor["role"];
        authors.push({
          role: ["author", "co-author", "editor", "contributor", "translator"].includes(role) ? role : "co-author",
          title: formData[`coauthor-${i}-title`] || undefined,
          firstName: n.firstName,
          lastName: n.lastName,
          email: formData[`coauthor-${i}-email`] || "",
          institution: formData[`coauthor-${i}-affiliation`] || "",
          academicQualification: (formData[`coauthor-${i}-academicQualification`] || "").trim(),
          biography: (formData[`coauthor-${i}-biography`] || "").trim(),
        });
      }
    }

    const payload = {
      authors,
      mailing: {
        addressLine1: formData.address || "",
        city: formData.city || "",
        state: formData.state || "",
        postalCode: formData.zip || "",
        country: country || "",
      },
      book: {
        title: formData.proposedTitle || "",
        subtitle: formData.proposedSubtitle?.trim() || undefined,
        type: (bookType === "edited" ? "edited-volume" : "monograph") as "monograph" | "edited-volume",
        subject: formData.primarySubject || "",
        language: formData.languages || "",
        estimatedWordCount: parseInt(formData.wordCount || "0", 10) || 0,
        estimatedCompletionDate: formData.submissionDate || "",
        isPreviouslyPublished: false,
        hasIllustrations: (parseInt(formData.illustrations || "0", 10) || 0) > 0,
        illustrationCount: parseInt(formData.illustrations || "0", 10) || 0,
        hasTables: false,
      },
      description: {
        abstract: formData.briefSummary || "",
        tableOfContents: formData.tableOfContents || "",
        keyFeatures: formData.keyFeatures || "",
        uniqueSellingPoints: formData.uniqueContribution || "",
      },
      marketing: {
        targetAudience: formData.audience || "",
        competingTitles: formData.competingTitles || "",
        primaryMarket: formData.primaryMarket || "",
        recommendedReviewers: formData.recommendedReviewers || "",
        conferences: formData.conferences || "",
        promotionalChannels: formData.promotionalChannels || "",
      },
      manuscript: {},
      agreement: {
        acceptedTerms: true,
        acceptedPrivacyPolicy: true,
        signedBy: formData.fullName || "",
        signedAt: new Date().toISOString(),
      },
    };

    setIsSubmitting(true);
    try {
      const res = await submitProposal(payload, {
        cv: cvFile,
        coAuthorCvs:
          hasCoAuthors === "yes"
            ? Array.from({ length: parseInt(coAuthorCount) || 1 }, (_, i) => coAuthorCvFiles[i] || null)
            : [],
        sampleChapters: sampleFiles,
        additionalFiles: supportingFiles,
        completeManuscript: completeManuscriptFile,
      });
      if (res?.data?.referenceNumber) setReferenceNumber(res.data.referenceNumber);
      setIsSubmitted(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err instanceof ProposalValidationError) {
        const fieldErrors: Record<string, string> = {};
        for (const [key, message] of Object.entries(err.details)) {
          const field = mapApiErrorKey(key);
          if (!field) continue;
          fieldErrors[field] = field.endsWith("cv") ? "CV file required" : message;
        }
        if (Object.keys(fieldErrors).length > 0) {
          setErrors((prev) => ({ ...prev, ...fieldErrors }));
          // Lead-author fields are on step 1; co-author fields on COAUTHOR_STEP.
          const leadError = Object.keys(fieldErrors).some((f) => !f.startsWith("coauthor-"));
          setCurrentStep(leadError ? 1 : COAUTHOR_STEP);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
      toast({
        title: "Submission failed",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderCoAuthorFields = () => {
    const count = parseInt(coAuthorCount) || 1;
    return Array.from({ length: count }, (_, i) => (
      <div key={i} className="space-y-4 pt-6 border-t border-border">
        <h3 className="text-base font-semibold text-foreground">
          {coAuthorGroupLabel} {i + 1}
        </h3>
        {renderTitleField(`coauthor-${i}-title`)}
        {bookType !== "monograph" && (
          <div className="space-y-1">
            <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
              Role <span className="text-accent font-normal italic">(Required)</span>
            </Label>
            <RadioGroup
              value={coAuthorRoles[i] || ""}
              onValueChange={(v) => {
                setCoAuthorRoles((prev) => ({ ...prev, [i]: v }));
                clearError(`coauthor-${i}-role`);
              }}
              className="flex flex-wrap gap-4 pt-1"
            >
              {coAuthorRoleOptions.map((role) => (
                <div key={role} className="flex items-center space-x-2">
                  <RadioGroupItem value={role.toLowerCase()} id={`role-${i}-${role}`} />
                  <Label htmlFor={`role-${i}-${role}`} className="font-normal cursor-pointer">
                    {role}
                  </Label>
                </div>
              ))}
            </RadioGroup>
            {errors[`coauthor-${i}-role`] && <p className="text-xs text-destructive mt-1">{errors[`coauthor-${i}-role`]}</p>}
          </div>
        )}
        <FieldInput label="Name" required value={formData[`coauthor-${i}-name`] || ""} onChange={(v) => updateField(`coauthor-${i}-name`, v)} error={errors[`coauthor-${i}-name`]} />
        <FieldInput label="Email" type="email" required value={formData[`coauthor-${i}-email`] || ""} onChange={(v) => updateField(`coauthor-${i}-email`, v)} error={errors[`coauthor-${i}-email`]} />
        <div className="space-y-1">
          <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
            Upload CV <span className="text-accent font-normal italic">(Required)</span>
          </Label>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 px-4 py-2 border border-input bg-background cursor-pointer hover:bg-muted transition-colors text-sm">
              <Upload className="w-4 h-4" />
              Choose File
              <input
                type="file"
                accept=".pdf,.doc,.docx"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setCoAuthorCvFiles((prev) => ({ ...prev, [i]: file }));
                  if (file) clearError(`coauthor-${i}-cv`);
                }}
              />
            </label>
            <span className="text-sm text-muted-foreground">{coAuthorCvFiles[i]?.name || "No file chosen"}</span>
          </div>
          <p className="text-xs text-muted-foreground">PDF, DOC or DOCX, max 10MB</p>
          {errors[`coauthor-${i}-cv`] && <p className="text-xs text-destructive mt-1">{errors[`coauthor-${i}-cv`]}</p>}
        </div>
        <FieldInput label="Affiliation (optional)" value={formData[`coauthor-${i}-affiliation`] || ""} onChange={(v) => updateField(`coauthor-${i}-affiliation`, v)} error={errors[`coauthor-${i}-affiliation`]} />
        {renderAuthorProfileFields(`coauthor-${i}-`)}
      </div>
    ));
  };

  return (
    <div className="min-h-screen bg-white">
      <Header />
      <Dialog
        open={showDisclaimer}
        onOpenChange={(open) => {
          if (!open) navigate(-1);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-baskerville text-2xl text-[#333333]">
              A Quick Note Before You Begin
            </DialogTitle>
            <DialogDescription className="sr-only">
              A friendly note about using AI tools while preparing your proposal.
            </DialogDescription>
          </DialogHeader>
          <div
            className="space-y-3 text-[13px] leading-relaxed text-[#666666]"
            style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}
          >
            <h3 className="text-sm font-semibold text-[#444444]">AI-Generated Content</h3>
            <p>
              AI tools may be used to assist with writing, editing, translation, or summarising,
              but no part of the book should be written by AI alone unless it has been thoroughly
              reread, checked, and rewritten by the author or editor.
            </p>
            <p>
              AI-generated material must be checked for factual errors, hallucinated claims,
              invented quotations, incorrect bibliographic entries, false citations, and
              misleading summaries. We use a vetting process that may identify passages likely to
              have been generated or insufficiently checked. In such cases, we may ask for
              sections to be withdrawn, rewritten, or substantially revised before production
              continues.
            </p>
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="outline"
              onClick={() => navigate(-1)}
              className="rounded-none uppercase"
            >
              Not now
            </Button>
            <Button
              variant="outline"
              asChild
              className="rounded-none uppercase border-[#C75B2A] text-[#C75B2A] hover:bg-[#C75B2A]/10 hover:text-[#C75B2A]"
            >
              <a
                href="/p/artificial-intelligence-research-integrity-and-content-authenticity-policy"
                target="_blank"
                rel="noopener noreferrer"
              >
                Read more
              </a>
            </Button>
            <Button
              onClick={() => setShowDisclaimer(false)}
              className="rounded-none uppercase bg-[#C75B2A] hover:bg-[#a84a22] text-white"
            >
              Got it, let's begin
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div className="w-full bg-[#F4F3EC] pt-24 sm:pt-28">
        <div className="container-wide h-[200px] flex items-center justify-between">
          <h1 className="text-[40px] leading-[1.2] font-baskerville font-normal text-[#333333] my-[10px]">Book Proposal Form</h1>
          <PageBreadcrumb currentPage="Book Proposal Form" />
        </div>
      </div>

      <main>
        {/* Form Section */}
        <section className="py-12 bg-white">
          {isSubmitted ? (
            <div className="container-wide max-w-3xl mx-auto text-center py-16">
              <p className="text-muted-foreground mb-12 text-sm">
                Please note that we publish in English only and do not provide translation services at this time.
                Submissions in languages other than English will not be considered for publication.
              </p>
              <h2 className="font-baskerville text-[40px] leading-[1.2] text-[#333333] mb-10">Submission Successful</h2>
              <div className="flex justify-center mb-10">
                <CheckCircle2 className="w-24 h-24 text-[#1F9D55] stroke-[1.5]" />
              </div>
              {referenceNumber && (
                <p className="text-[#333333] text-base mb-6">
                  Your reference number: <span className="font-semibold">{referenceNumber}</span>
                </p>
              )}
              <p className="text-[#333333] text-base leading-relaxed mb-8 max-w-2xl mx-auto">
                Once you have completed and submitted your proposal, it will be carefully reviewed by our editorial team.
                We will evaluate its suitability for publication, taking into account factors such as originality,
                scholarly contribution, and alignment with our publishing programme. You can expect to receive a
                response within six weeks of submission. At that stage, we will inform you whether your proposal has
                been accepted for publication, requires further development, or cannot be taken forward.
              </p>
              <p className="text-[#333333] text-base leading-relaxed max-w-2xl mx-auto">
                If your proposal is successful, we will guide you through the next steps, which include formalizing the
                contributor agreement and preparing your manuscript for submission.
              </p>
            </div>
          ) : (
          <div className="container-wide max-w-7xl mx-auto">
            {/* Notice */}
            <p className="text-muted-foreground mb-8 text-sm md:text-sm">
              Please note that we publish in English only and do not provide translation services at this time.
              Submissions in languages other than English will not be considered for publication.
            </p>

            {/* Progress */}
            <div className="mb-8">
              <p className="text-sm text-muted-foreground mb-2">
                Step {currentStep} of {TOTAL_STEPS}
              </p>
              <div className="relative w-full">
                <div className="h-6 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-[#E4573D] transition-all flex items-center justify-end pr-3 text-xs font-semibold text-white"
                    style={{ width: `${progress}%` }}
                  >
                    {progress}%
                  </div>
                </div>
              </div>
            </div>

            {/* Step Content */}
            <div className="space-y-6">
              {currentStep === 1 && (
                <>
                  {renderTitleField("title")}
                  <FieldInput label="Full Name" required value={formData.fullName} onChange={(v) => updateField("fullName", v)} error={errors.fullName} />
                  <FieldInput label="Email Address" type="email" required value={formData.email} onChange={(v) => updateField("email", v)} error={errors.email} />
                  <FieldInput label="Phone Number" type="tel" required value={formData.phone} onChange={(v) => updateField("phone", v)} error={errors.phone} />
                  <FieldInput label="Institution or Organisation" required value={formData.institution} onChange={(v) => updateField("institution", v)} error={errors.institution} />
                  <FieldInput label="Current Position" required value={formData.position} onChange={(v) => updateField("position", v)} error={errors.position} />
                  {renderAuthorProfileFields("")}

                  <div className="space-y-1">
                    <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
                      CV Upload (PDF/DOCX) <span className="text-accent font-normal italic">(Required)</span>
                    </Label>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-2 px-4 py-2 border border-input bg-background cursor-pointer hover:bg-muted transition-colors text-sm">
                        <Upload className="w-4 h-4" />
                        Choose File
                        <input
                          type="file"
                          accept=".pdf,.docx"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0] || null;
                            setCvFile(file);
                            if (file) clearError("cv");
                          }}
                        />
                      </label>
                      <span className="text-sm text-muted-foreground">{cvFile ? cvFile.name : "No file chosen"}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">Max. file size: 10 MB.</p>
                    {errors.cv && <p className="text-xs text-destructive mt-1">{errors.cv}</p>}
                  </div>
                </>
              )}

              {currentStep === 2 && (
                <>
                  <h2 className="text-2xl font-serif text-foreground pb-2">Mailing</h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
                    <div className="space-y-1">
                      <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
                        Country <span className="text-accent font-normal italic">(Required)</span>
                      </Label>
                      <Select value={country} onValueChange={(v) => { setCountry(v); clearError("country"); }}>
                        <SelectTrigger>
                          <SelectValue placeholder="Please Select Country" />
                        </SelectTrigger>
                        <SelectContent>
                          {[
                            "Afghanistan","Albania","Algeria","Argentina","Armenia","Australia","Austria","Azerbaijan",
                            "Bahamas","Bahrain","Bangladesh","Barbados","Belarus","Belgium","Belize","Benin","Bhutan",
                            "Bolivia","Bosnia and Herzegovina","Botswana","Brazil","Brunei Darussalam","Bulgaria",
                            "Burkina Faso","Burundi","Cambodia","Cameroon","Canada","Chad","Chile","China","Colombia",
                            "Congo","Costa Rica","Croatia","Cuba","Cyprus","Czechia","Denmark","Djibouti",
                            "Dominican Republic","Ecuador","Egypt","El Salvador","Estonia","Ethiopia","Fiji","Finland",
                            "France","Gabon","Gambia","Georgia","Germany","Ghana","Greece","Guatemala","Guinea","Haiti",
                            "Honduras","Hong Kong","Hungary","Iceland","India","Indonesia","Iran","Iraq","Ireland",
                            "Israel","Italy","Jamaica","Japan","Jordan","Kazakhstan","Kenya","Kuwait","Kyrgyzstan",
                            "Latvia","Lebanon","Liberia","Libya","Lithuania","Luxembourg","Madagascar","Malawi",
                            "Malaysia","Maldives","Mali","Malta","Mexico","Moldova","Monaco","Mongolia","Montenegro",
                            "Morocco","Mozambique","Myanmar","Namibia","Nepal","Netherlands","New Zealand","Nicaragua",
                            "Niger","Nigeria","North Macedonia","Norway","Oman","Pakistan","Panama","Papua New Guinea",
                            "Paraguay","Peru","Philippines","Poland","Portugal","Qatar","Romania","Russian Federation",
                            "Rwanda","Saudi Arabia","Senegal","Serbia","Sierra Leone","Singapore","Slovakia","Slovenia",
                            "Somalia","South Africa","South Sudan","Spain","Sri Lanka","Sudan","Sweden","Switzerland",
                            "Taiwan","Tajikistan","Tanzania","Thailand","Togo","Trinidad and Tobago","Tunisia",
                            "Türkiye","Uganda","Ukraine","United Arab Emirates","United Kingdom","United States",
                            "Uruguay","Uzbekistan","Venezuela","Viet Nam","Yemen","Zambia","Zimbabwe",
                          ].map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {errors.country && <p className="text-xs text-destructive mt-1">{errors.country}</p>}
                    </div>
                    <FieldInput label="State / Province / Region / County" required value={formData.state} onChange={(v) => updateField("state", v)} error={errors.state} />
                    <FieldInput label="City" required value={formData.city} onChange={(v) => updateField("city", v)} error={errors.city} />
                    <FieldInput label="Address" required value={formData.address} onChange={(v) => updateField("address", v)} error={errors.address} />
                    <div className="md:col-span-1">
                      <FieldInput label="ZIP / Postal Code" required value={formData.zip} onChange={(v) => updateField("zip", v)} error={errors.zip} />
                    </div>
                  </div>
                </>
              )}

              {currentStep === 3 && (
                <>
                  <h2 className="text-2xl font-serif text-foreground pb-2">Book Details</h2>
                  <FieldInput
                    label="Proposed Title"
                    required
                    value={formData.proposedTitle}
                    maxLength={Math.max(titleLength, TITLE_SUBTITLE_MAX - subtitleLength)}
                    onChange={(v) => {
                      updateField("proposedTitle", v);
                      clearError("proposedSubtitle");
                    }}
                    error={errors.proposedTitle}
                  />
                  <div className="space-y-1">
                    <FieldInput
                      label="Proposed Subtitle"
                      value={formData.proposedSubtitle}
                      maxLength={Math.max(subtitleLength, TITLE_SUBTITLE_MAX - titleLength)}
                      onChange={(v) => updateField("proposedSubtitle", v)}
                      error={errors.proposedSubtitle}
                    />
                    <p
                      className={`text-xs text-right ${titleSubtitleLength > TITLE_SUBTITLE_MAX ? "text-destructive" : "text-muted-foreground"}`}
                      aria-live="polite"
                    >
                      Title + subtitle: {titleSubtitleLength}/{TITLE_SUBTITLE_MAX} characters (including spaces)
                    </p>
                  </div>
                  <FieldInput label="Primary Subject (e.g. History, Law, Computer Science)" required value={formData.primarySubject} onChange={(v) => updateField("primarySubject", v)} error={errors.primarySubject} />
                  <div className="space-y-1">
                    <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
                      Type of Book <span className="text-accent font-normal italic">(Required)</span>
                    </Label>
                    <RadioGroup value={bookType} onValueChange={(v) => { setBookType(v); clearError("bookType"); }} className="flex flex-col gap-3 pt-2">
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="monograph" id="type-monograph" />
                        <Label htmlFor="type-monograph" className="font-normal cursor-pointer">
                          Monograph
                        </Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="edited" id="type-edited" />
                        <Label htmlFor="type-edited" className="font-normal cursor-pointer">
                          Edited Collection
                        </Label>
                      </div>
                    </RadioGroup>
                    {errors.bookType && <p className="text-xs text-destructive mt-1">{errors.bookType}</p>}
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
                      {coAuthorGroupLabel}{" "}
                      <span className="text-accent font-normal italic">(Required)</span>
                    </Label>
                    <RadioGroup value={hasCoAuthors} onValueChange={(v) => { setHasCoAuthors(v); clearError("hasCoAuthors"); }} className="flex gap-6 pt-1">
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="yes" id="coauthors-yes" />
                        <Label htmlFor="coauthors-yes" className="font-normal cursor-pointer">
                          Yes
                        </Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="no" id="coauthors-no" />
                        <Label htmlFor="coauthors-no" className="font-normal cursor-pointer">
                          No
                        </Label>
                      </div>
                    </RadioGroup>
                    {errors.hasCoAuthors && <p className="text-xs text-destructive mt-1">{errors.hasCoAuthors}</p>}
                  </div>

                  {hasCoAuthors === "yes" && (
                    <>
                      <div className="space-y-1">
                        <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
                          How many {coAuthorGroupLabel}{" "}
                          <span className="text-accent font-normal italic">(Required)</span>
                        </Label>
                        <Select value={coAuthorCount} onValueChange={setCoAuthorCount}>
                          <SelectTrigger className="max-w-[200px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Array.from({ length: 10 }, (_, i) => (
                              <SelectItem key={i + 1} value={String(i + 1)}>
                                {i + 1}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {renderCoAuthorFields()}
                    </>
                  )}
                </>
              )}

              {currentStep === 4 && (
                <>
                  <h2 className="text-2xl font-serif text-foreground pb-2">Book Description</h2>
                  <FieldTextarea label="Brief Summary of the Book (approx. 200–500 words)" required rows={6} value={formData.briefSummary} onChange={(v) => updateField("briefSummary", v)} error={errors.briefSummary} />
                  <FieldTextarea label="Key Features or Selling Points" required rows={4} value={formData.keyFeatures} onChange={(v) => updateField("keyFeatures", v)} error={errors.keyFeatures} />
                  <FieldTextarea label="Table of Contents (chapter list or outline)" required rows={6} value={formData.tableOfContents} onChange={(v) => updateField("tableOfContents", v)} error={errors.tableOfContents} />
                  <FieldTextarea label="Intended Audience" required rows={3} value={formData.audience} onChange={(v) => updateField("audience", v)} error={errors.audience} />
                  <FieldInput label="Estimated final word count (between 35,000 and 200,000 words)" type="number" required value={formData.wordCount} onChange={(v) => updateField("wordCount", v)} error={errors.wordCount} />
                  <FieldInput label="Number of illustrations/figures/tables (if any)" type="number" required value={formData.illustrations} onChange={(v) => updateField("illustrations", v)} error={errors.illustrations} />
                  <FieldInput label="Languages used (if more than English)" required value={formData.languages} onChange={(v) => updateField("languages", v)} error={errors.languages} />
                </>
              )}

              {currentStep === 5 && (
                <>
                  <h2 className="text-2xl font-serif text-foreground pb-2">Marketing and Promotion</h2>
                  <FieldTextarea
                    label="Competing Titles (minimum two examples with author, title, and publisher)"
                    required
                    rows={4}
                    value={formData.competingTitles}
                    onChange={(v) => updateField("competingTitles", v)}
                    error={errors.competingTitles}
                  />
                  <FieldTextarea
                    label="What unique contribution does your book make compared to these existing titles?"
                    required
                    rows={4}
                    value={formData.uniqueContribution}
                    onChange={(v) => updateField("uniqueContribution", v)}
                    error={errors.uniqueContribution}
                  />
                  <FieldInput
                    label="Primary Market (e.g. UK / US / EU / Global)"
                    required
                    value={formData.primaryMarket}
                    onChange={(v) => updateField("primaryMarket", v)}
                    error={errors.primaryMarket}
                  />
                  <FieldTextarea
                    label="Recommended Reviewers (names, affiliations, and emails)"
                    required
                    rows={3}
                    value={formData.recommendedReviewers}
                    onChange={(v) => updateField("recommendedReviewers", v)}
                    error={errors.recommendedReviewers}
                  />
                  <FieldTextarea
                    label="Relevant Conferences or Academic Events"
                    required
                    rows={3}
                    value={formData.conferences}
                    onChange={(v) => updateField("conferences", v)}
                    error={errors.conferences}
                  />
                  <FieldTextarea
                    label="Promotional Channels (e.g. social media, journals, mailing lists)"
                    required
                    rows={3}
                    value={formData.promotionalChannels}
                    onChange={(v) => updateField("promotionalChannels", v)}
                    error={errors.promotionalChannels}
                  />
                </>
              )}

              {currentStep === 6 && (
                <>
                  <h2 className="text-2xl font-serif text-foreground pb-2">Manuscript Status</h2>
                  <div className="space-y-1">
                    <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
                      Current stage of the manuscript <span className="text-accent font-normal italic">(Required)</span>
                    </Label>
                    <Select value={manuscriptStage} onValueChange={setManuscriptStage}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select stage" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="not-started">Not yet started</SelectItem>
                        <SelectItem value="in-progress">In progress</SelectItem>
                        <SelectItem value="draft-completed">Draft completed</SelectItem>
                        <SelectItem value="finalised">Finalised</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <FieldInput label="When do you expect to submit the final manuscript?" type="date" required value={formData.submissionDate} onChange={(v) => updateField("submissionDate", v)} error={errors.submissionDate} min={new Date().toISOString().split("T")[0]} />
                </>
              )}

              {currentStep === 7 && (
                <>
                  <h2 className="text-2xl font-serif text-foreground pb-2">Sample Material</h2>

                  <div className="space-y-1">
                    <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
                      Upload at least one sample chapter <span className="text-accent font-normal italic">(Required)</span>
                    </Label>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-2 px-4 py-2 border border-input bg-background cursor-pointer hover:bg-muted transition-colors text-sm">
                        <Upload className="w-4 h-4" />
                        Choose Files
                        <input
                          type="file"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            const { accepted, error } = checkFileSizes(Array.from(e.target.files || []));
                            setSampleFiles(accepted);
                            setErrors((prev) => ({ ...prev, sampleFiles: error }));
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <span className="text-sm text-muted-foreground">
                        {sampleFiles.length > 0 ? sampleFiles.map((f) => f.name).join(", ") : "No files chosen"}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">Max. file size: {MAX_UPLOAD_LABEL} per file.</p>
                    {errors.sampleFiles && <p role="alert" className="text-sm text-destructive">{errors.sampleFiles}</p>}
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
                      Upload additional supporting files <span className="text-accent font-normal italic">(Required)</span>
                    </Label>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-2 px-4 py-2 border border-input bg-background cursor-pointer hover:bg-muted transition-colors text-sm">
                        <Upload className="w-4 h-4" />
                        Choose Files
                        <input
                          type="file"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            const { accepted, error } = checkFileSizes(Array.from(e.target.files || []));
                            setSupportingFiles(accepted);
                            setErrors((prev) => ({ ...prev, supportingFiles: error }));
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <span className="text-sm text-muted-foreground">
                        {supportingFiles.length > 0 ? supportingFiles.map((f) => f.name).join(", ") : "No files chosen"}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">Max. file size: {MAX_UPLOAD_LABEL} per file.</p>
                    {errors.supportingFiles && <p role="alert" className="text-sm text-destructive">{errors.supportingFiles}</p>}
                  </div>

                  <div className="space-y-2 pt-2">
                    <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
                      Complete Manuscript (Optional)
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Only upload if your full manuscript is ready for review. Do not upload a work-in-progress — a sample chapter is sufficient if your manuscript is not yet complete.
                    </p>
                    <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={completeManuscriptConfirmed}
                        onChange={(e) => {
                          setCompleteManuscriptConfirmed(e.target.checked);
                          if (!e.target.checked) setCompleteManuscriptFile(null);
                        }}
                        className="mt-1"
                      />
                      <span>I confirm this is a complete, final manuscript</span>
                    </label>
                    <div className="flex items-center gap-3">
                      <label className={`inline-flex items-center gap-2 px-4 py-2 border border-input bg-background text-sm ${completeManuscriptConfirmed ? "cursor-pointer hover:bg-muted" : "opacity-50 cursor-not-allowed"} transition-colors`}>
                        <Upload className="w-4 h-4" />
                        Choose File
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx"
                          className="hidden"
                          disabled={!completeManuscriptConfirmed}
                          onChange={(e) => {
                            const { accepted, error } = checkFileSizes(Array.from(e.target.files || []).slice(0, 1));
                            setCompleteManuscriptFile(accepted[0] || null);
                            setErrors((prev) => ({ ...prev, completeManuscript: error }));
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <span className="text-sm text-muted-foreground">
                        {completeManuscriptFile ? completeManuscriptFile.name : "No file chosen"}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">PDF, DOC or DOCX. Max. file size: {MAX_UPLOAD_LABEL}.</p>
                    {errors.completeManuscript && <p role="alert" className="text-sm text-destructive">{errors.completeManuscript}</p>}
                  </div>

                  <h2 className="text-2xl font-serif text-foreground pb-2 pt-4">Additional Comments and Permissions</h2>
                  <FieldTextarea label="Any additional notes or context from the author" required rows={4} value={formData.additionalNotes} onChange={(v) => updateField("additionalNotes", v)} error={errors.additionalNotes} />
                  <FieldTextarea
                    label="Are there any permissions you need to obtain from other copyright holders?"
                    required
                    rows={3}
                    value={formData.permissions}
                    onChange={(v) => updateField("permissions", v)}
                    error={errors.permissions}
                  />

                  <p className="text-sm text-muted-foreground pt-4">
                    Please check over your information thoroughly and click the submit button below.
                  </p>

                  <div className="flex items-start gap-3 pt-2">
                    <input
                      id="ai-declaration"
                      type="checkbox"
                      checked={aiDeclaration}
                      onChange={(e) => {
                        setAiDeclaration(e.target.checked);
                        if (e.target.checked) setAiDeclarationError("");
                      }}
                      className="mt-1 w-4 h-4 accent-[#C75B2A] cursor-pointer"
                    />
                    <label
                      htmlFor="ai-declaration"
                      className="text-[15px] leading-relaxed text-[#333333] cursor-pointer"
                      style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}
                    >
                      By proceeding with this submission, you confirm that the material you provide
                      is your own scholarly work, that all references, citations, quotations and
                      factual claims have been checked by you, and that you have not submitted
                      AI-generated scholarly content as original work.
                    </label>
                  </div>
                  {aiDeclarationError && (
                    <p className="text-sm text-[#C75B2A] -mt-2 ml-7">{aiDeclarationError}</p>
                  )}
                </>
              )}
            </div>

            {/* Navigation */}
            <div className="flex items-center gap-4 mt-10 pt-6">
              {currentStep > 1 && (
                <Button variant="outline" onClick={handlePrevious} className="px-8 py-3 rounded-none text-sm font-semibold tracking-wider">
                  PREVIOUS
                </Button>
              )}

              {currentStep < TOTAL_STEPS ? (
                <Button onClick={handleNext} className="px-8 py-3 rounded-none text-sm font-semibold tracking-wider bg-[#e4573d] hover:bg-[#e4573d]/90 text-white">
                  NEXT
                </Button>
              ) : (
                <Button onClick={handleSubmit} disabled={isSubmitting} className="px-8 py-3 rounded-none text-sm font-semibold tracking-wider bg-[#e4573d] hover:bg-[#e4573d]/90 text-white gap-2">
                  {isSubmitting ? (
                    "SUBMITTING..."
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      SUBMIT
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
};

 const FieldInput = ({
   label,
   required,
   type = "text",
   value,
   onChange,
   error,
   maxLength,
   min,
   placeholder,
   showCount,
 }: {
   label: string;
   required?: boolean;
   type?: string;
   value?: string;
   onChange?: (value: string) => void;
   error?: string;
   maxLength?: number;
   min?: string;
   placeholder?: string;
   showCount?: boolean;
 }) => (
   <div className="space-y-1">
     <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
       {label} {required && <span className="text-accent font-normal italic">(Required)</span>}
     </Label>
     <Input
       type={type === "number" ? "text" : type}
       inputMode={type === "tel" ? "tel" : type === "number" ? "numeric" : undefined}
       required={required}
       value={value ?? ""}
       min={min}
       placeholder={placeholder}
       maxLength={maxLength ?? (type === "email" ? 255 : type === "tel" ? 20 : 500)}
       onChange={(e) => {
         let v = e.target.value;
         if (type === "tel") v = v.replace(/[^0-9+\s\-()]/g, "");
         if (type === "number") v = v.replace(/[^0-9]/g, "");
         onChange?.(v);
       }}
       className={`border rounded-none shadow-none focus-visible:ring-0 px-3 py-2 bg-[#f5f5f5] ${error ? "border-destructive" : "border-input"}`}
       aria-invalid={!!error}
     />
     {showCount && maxLength && <CharCount value={value} max={maxLength} />}
     {error && <p className="text-xs text-destructive mt-1">{error}</p>}
   </div>
 );

const CharCount = ({ value, max }: { value?: string; max: number }) => (
  <p className="text-xs text-muted-foreground text-right">
    {(value ?? "").length}/{max}
  </p>
);

const FieldTextarea = ({
  label,
  required,
  rows = 4,
  value,
  onChange,
  error,
  maxLength = 2000,
  placeholder,
  showCount,
}: {
  label: string;
  required?: boolean;
  rows?: number;
  value?: string;
  onChange?: (value: string) => void;
  error?: string;
  maxLength?: number;
  placeholder?: string;
  showCount?: boolean;
}) => (
  <div className="space-y-1">
    <Label className="text-[16px] font-bold text-[#696969]" style={{ fontFamily: '"Nunito Sans", system-ui, sans-serif' }}>
      {label} {required && <span className="text-accent font-normal italic">(Required)</span>}
    </Label>
    <Textarea
      required={required}
      rows={rows}
      value={value ?? ""}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => onChange?.(e.target.value)}
      className={`border rounded-none shadow-none focus-visible:ring-0 px-3 py-2 bg-[#f5f5f5] resize-vertical ${error ? "border-destructive" : "border-input"}`}
      aria-invalid={!!error}
    />
    {showCount && <CharCount value={value} max={maxLength} />}
    {error && <p className="text-xs text-destructive mt-1">{error}</p>}
  </div>
);

export default SubmitProposal;
