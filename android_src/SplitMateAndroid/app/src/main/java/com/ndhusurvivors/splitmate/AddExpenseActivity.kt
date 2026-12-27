package com.ndhusurvivors.splitmate

import android.R as AndroidR
import android.app.DatePickerDialog
import android.os.Bundle
import android.view.View
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.Spinner
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale

/** Form to add a new expense to a group. The amount is split equally among the checked members. */
class AddExpenseActivity : BaseActivity() {

    private class Member(val id: Int, val name: String) {
        override fun toString(): String = if (id == Session.userId) "$name (you)" else name
    }

    private class FormData(val members: List<Member>, val categories: List<String>)

    private var groupId = 0
    private var members: List<Member> = emptyList()
    private val checkBoxes = mutableListOf<Pair<Member, CheckBox>>()

    private lateinit var descriptionInput: EditText
    private lateinit var amountInput: EditText
    private lateinit var dateInput: TextView
    private lateinit var categorySpinner: Spinner
    private lateinit var paidBySpinner: Spinner
    private lateinit var splitList: LinearLayout
    private lateinit var saveButton: Button
    private lateinit var progress: ProgressBar

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_add_expense)
        title = "Add expense"

        groupId = intent.getIntExtra("groupId", 0)
        descriptionInput = findViewById(R.id.descriptionInput)
        amountInput = findViewById(R.id.amountInput)
        dateInput = findViewById(R.id.dateInput)
        categorySpinner = findViewById(R.id.categorySpinner)
        paidBySpinner = findViewById(R.id.paidBySpinner)
        splitList = findViewById(R.id.splitList)
        saveButton = findViewById(R.id.saveButton)
        progress = findViewById(R.id.progress)

        dateInput.text = today()
        dateInput.setOnClickListener { pickDate() }
        saveButton.setOnClickListener { save() }

        setBusy(true)
        runAsync({
            val group = Api.group(groupId)
            val list = group.optJSONArray("members") ?: JSONArray()
            val ms = (0 until list.length()).map {
                val m = list.getJSONObject(it)
                Member(m.getInt("id"), m.getString("name"))
            }
            val cats = Api.categories()
            FormData(ms, (0 until cats.length()).map { cats.getString(it) })
        }) { data ->
            setBusy(false)
            fillForm(data)
        }
    }

    private fun fillForm(data: FormData) {
        members = data.members

        categorySpinner.adapter = ArrayAdapter(this, AndroidR.layout.simple_spinner_dropdown_item, data.categories)

        paidBySpinner.adapter = ArrayAdapter(this, AndroidR.layout.simple_spinner_dropdown_item, members)
        val me = members.indexOfFirst { it.id == Session.userId }
        if (me >= 0) paidBySpinner.setSelection(me)

        splitList.removeAllViews()
        checkBoxes.clear()
        for (m in members) {
            val box = CheckBox(this).apply {
                text = m.toString()
                isChecked = true
            }
            checkBoxes.add(m to box)
            splitList.addView(box)
        }
    }

    private fun pickDate() {
        val parts = dateInput.text.toString().split("-")
        val cal = Calendar.getInstance()
        val year = parts.getOrNull(0)?.toIntOrNull() ?: cal.get(Calendar.YEAR)
        val month = (parts.getOrNull(1)?.toIntOrNull() ?: (cal.get(Calendar.MONTH) + 1)) - 1
        val day = parts.getOrNull(2)?.toIntOrNull() ?: cal.get(Calendar.DAY_OF_MONTH)
        DatePickerDialog(this, { _, y, m, d ->
            dateInput.text = String.format(Locale.US, "%04d-%02d-%02d", y, m + 1, d)
        }, year, month, day).show()
    }

    private fun setBusy(busy: Boolean) {
        progress.visibility = if (busy) View.VISIBLE else View.GONE
        saveButton.isEnabled = !busy
    }

    private fun save() {
        val description = descriptionInput.text.toString().trim()
        val amount = amountInput.text.toString().trim().toIntOrNull()
        val payer = paidBySpinner.selectedItem as? Member
        val category = categorySpinner.selectedItem as? String ?: "Other"
        val split = checkBoxes.filter { it.second.isChecked }.map { it.first.id }

        if (description.isEmpty()) { toast("Please say what the expense was"); return }
        if (amount == null || amount <= 0) { toast("Please enter an amount above 0"); return }
        if (payer == null) { toast("Please choose who paid"); return }
        if (split.isEmpty()) { toast("Choose at least one person to split with"); return }

        val body = JSONObject()
            .put("description", description)
            .put("amount", amount)
            .put("date", dateInput.text.toString())
            .put("category", category)
            .put("paidBy", payer.id)
            .put("splitAmong", JSONArray(split))

        setBusy(true)
        runAsync({ Api.addExpense(groupId, body) }) {
            toast("Expense added")
            finish()
        }
    }

    override fun onError(e: Exception) {
        setBusy(false)
        super.onError(e)
    }
}
