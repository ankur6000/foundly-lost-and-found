"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { PHONE_COUNTRIES } from "@/lib/phone-countries";

export function PhoneCountryPicker() {
  const [countryIso, setCountryIso] = useState("IN");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const selectedCountry = PHONE_COUNTRIES.find(({ iso }) => iso === countryIso) ?? PHONE_COUNTRIES[0];
  const filteredCountries = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return PHONE_COUNTRIES;
    return PHONE_COUNTRIES.filter(({ iso, name, dialCode }) =>
      `${name} ${iso} ${dialCode}`.toLocaleLowerCase().includes(query)
    );
  }, [search]);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !pickerRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [open]);

  function closePicker(restoreFocus: boolean) {
    setOpen(false);
    setSearch("");
    if (restoreFocus) triggerRef.current?.focus();
  }

  function chooseCountry(iso: string) {
    setCountryIso(iso);
    closePicker(true);
  }

  function focusOption(direction: "next" | "previous" | "first" | "last") {
    const options = optionsRef.current?.querySelectorAll<HTMLButtonElement>(".phone-country-option");
    if (!options?.length) return;
    const focusedIndex = Array.from(options).indexOf(document.activeElement as HTMLButtonElement);
    const nextIndex = direction === "first"
      ? 0
      : direction === "last"
        ? options.length - 1
        : direction === "next"
          ? (focusedIndex + 1) % options.length
          : (focusedIndex <= 0 ? options.length : focusedIndex) - 1;
    options[nextIndex].focus();
  }

  function handleOptionKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(event.key === "ArrowDown" ? "next" : "previous");
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      focusOption(event.key === "Home" ? "first" : "last");
    } else if (event.key === "Escape") {
      event.preventDefault();
      closePicker(true);
    }
  }

  return (
    <div
      className={`phone-country-picker${open ? " is-open" : ""}`}
      ref={pickerRef}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        className="phone-country-trigger"
        type="button"
        aria-label={`Country calling code: ${selectedCountry.name} ${selectedCountry.dialCode}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="phone-country-options"
        onClick={() => {
          if (open) closePicker(false);
          else {
            setSearch("");
            setOpen(true);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Image className="phone-country-flag" src={`/flags/${countryIso.toLowerCase()}.svg`} alt="" width={24} height={18} unoptimized />
        <span>{selectedCountry.dialCode}</span>
        <ChevronDown className="phone-country-chevron" size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="phone-country-panel">
          <input
            ref={searchRef}
            className="phone-country-search"
            type="search"
            aria-label="Search countries and calling codes"
            aria-controls="phone-country-options"
            placeholder="Search country or code"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                focusOption("first");
              } else if (event.key === "Enter" && filteredCountries.length > 0) {
                event.preventDefault();
                chooseCountry(filteredCountries[0].iso);
              } else if (event.key === "Escape") {
                event.preventDefault();
                closePicker(true);
              }
            }}
          />
          <div
            ref={optionsRef}
            className="phone-country-options"
            id="phone-country-options"
            role="listbox"
            aria-label="Countries"
          >
            {filteredCountries.map(({ iso, name, dialCode }) => (
              <button
                className="phone-country-option"
                id={`phone-country-option-${iso.toLowerCase()}`}
                key={iso}
                type="button"
                role="option"
                aria-selected={countryIso === iso}
                tabIndex={-1}
                onClick={() => chooseCountry(iso)}
                onKeyDown={handleOptionKeyDown}
              >
                <Image src={`/flags/${iso.toLowerCase()}.svg`} alt="" width={24} height={18} unoptimized />
                <span className="phone-country-name">{name}<small>{iso}</small></span>
                <strong>{dialCode}</strong>
              </button>
            ))}
            {filteredCountries.length === 0 && <p className="phone-country-empty">No countries found.</p>}
          </div>
        </div>
      )}
      <input type="hidden" name="phoneCountry" value={countryIso} />
    </div>
  );
}
